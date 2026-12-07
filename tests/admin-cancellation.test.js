const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
const member = { Username:'VolunteerA', EmailAddress:'member@example.test' };

function load(file, deps = {}, globals = {}) {
  const ctx = { module:{ exports:{} }, Buffer, URL, URLSearchParams, Date, process:{ env:{} }, console:{ error() {} },
    require(name) {
      if(name in deps) return deps[name];
      if(['crypto','node:crypto'].includes(name)) return crypto;
      throw new Error('Unexpected dependency: ' + name);
    }, ...globals };
  vm.runInNewContext(read(file), ctx, { filename:file });
  return ctx.module.exports;
}
function response() {
  return { headers:{}, setHeader(k,v) { this.headers[k] = v; },
    status(code) { this.code = code; return this; }, json(value) { this.body = plain(value); return this; } };
}
function adminModule(env = { ADMIN_PASSWORD:'test-secret' }, overrides = {}) {
  return load('lib/admin-auth.js', {
    './profile-store':{ findProfileByUsername:async () => member },
    './member-profile-store':{ findMemberProfileByUsername:async () => ({ Admin:'FALSE' }) },
    ...overrides,
  }, { process:{ env } });
}
function sessions() {
  return load('lib/session-token.js', {}, { process:{ env:{ SESSION_SECRET:'test-session-key-that-is-at-least-32-characters' } } });
}
function cancellationModule(value = 'FALSE', admin = adminModule(), writes = []) {
  return load('lib/scheduled-testing.js', {
    './google-sheets':{ readCellByGid:async (gid,cell) => {
      assert.equal(gid,'224036219'); assert.equal(cell,'B2');
      if(value instanceof Error) throw value;
      return value;
    } },
    './google-sheets-write':{ writeBooleanCellByGid:async (...args) => { writes.push(plain(args)); } },
    './admin-auth':admin,
  });
}
function loginFixture({ env = { ADMIN_PASSWORD:'test-secret' }, biAuthenticated = true, profileAdmin = 'FALSE', cancellation = 'FALSE' } = {}) {
  let biCalls = 0;
  const roles = adminModule(env, { './member-profile-store':{ findMemberProfileByUsername:async () => ({ Admin:profileAdmin }) } });
  const tokens = sessions();
  const handler = load('api/login.js', {
    '../lib/admin-auth':roles, '../lib/session-token':tokens,
    '../lib/profile-activity':{ recordSuccessfulLogin:async () => null },
    '../lib/scheduled-testing':cancellationModule(cancellation,roles),
    '../lib/better-impact-auth':{ verifyBetterImpactCredentials:async () => { biCalls++; return { status:200, authenticated:biAuthenticated }; } },
  }, { process:{ env } });
  return { roles, tokens, get biCalls() { return biCalls; }, async login(username,password) {
    const res = response();
    await handler({ method:'POST', headers:{}, socket:{ remoteAddress:'192.0.2.1' }, body:{ username,password } },res);
    return res;
  } };
}

test('standalone Admin login uses only the configured secret and signs the provider claim', async () => {
  const app = loginFixture({ cancellation:'TRUE' });
  for(const username of ['Admin','ADMIN','admin']) {
    const res = await app.login(username,'test-secret');
    assert.equal(res.code,200);
    assert.equal(res.body.username,'Admin');
    assert.equal(res.body.isAdmin,true);
    assert.equal(res.body.cancellation.canceled,true);
    const payload = app.tokens.verifySessionToken(app.tokens.parseCookies(res.headers['Set-Cookie']).cert_session);
    assert.equal(payload.authProvider,'local-admin');
    assert.equal(payload.sub,'Admin');
    assert.match(res.headers['Set-Cookie'], /HttpOnly; Secure; SameSite=Lax/);
    assert.doesNotMatch(JSON.stringify(res.body), /test-secret|ADMIN_PASSWORD/);
  }
  assert.equal(app.biCalls,0);
});

test('wrong or unconfigured Admin credentials never fall through to Better Impact or a default password', async () => {
  const app = loginFixture();
  assert.equal((await app.login('Admin','incorrect')).code,401);
  assert.equal(app.biCalls,0);
  const unconfigured = loginFixture({ env:{} });
  const res = await unconfigured.login('Admin','PASSWORD');
  assert.equal(res.code,503);
  assert.equal(unconfigured.biCalls,0);
  assert.equal(res.headers['Set-Cookie'],undefined);
});

test('standalone login throttles ten attempts and returns a retry interval', async () => {
  const app = loginFixture();
  for(let i=0;i<10;i++) assert.equal((await app.login('Admin','incorrect')).code,401);
  const res = await app.login('Admin','test-secret');
  assert.equal(res.code,429);
  assert.ok(Number(res.headers['Retry-After']) > 0);
  assert.equal(res.headers['Set-Cookie'],undefined);
});

test('personal admin accounts still authenticate through Better Impact and use the Profiles Admin flag', async () => {
  for(const [flag,expected] of [['TRUE',true],['FALSE',false],['',false]]) {
    const app = loginFixture({ profileAdmin:flag });
    const res = await app.login('VolunteerA','personal-password');
    assert.equal(res.code,200);
    assert.equal(app.biCalls,1);
    assert.equal(res.body.isAdmin,expected);
    const session = app.tokens.verifySessionToken(app.tokens.parseCookies(res.headers['Set-Cookie']).cert_session);
    assert.equal(session.authProvider,undefined);
  }
  const denied = loginFixture({ biAuthenticated:false, profileAdmin:'TRUE' });
  assert.equal((await denied.login('VolunteerA','wrong')).code,401);
});

test('a username alone grants no local admin privilege, and a changed provider claim invalidates the token', async () => {
  const roles = adminModule();
  assert.equal(roles.isLocalAdminSession({ sub:'Admin' }),false);
  assert.equal(roles.isLocalAdminSession({ sub:'VolunteerA',authProvider:'local-admin' }),false);
  assert.equal((await roles.resolveSessionProfile({ sub:'Admin' })).Admin,'FALSE');
  const tokens = sessions();
  const { token } = tokens.createSessionToken('Admin');
  const [encoded,signature] = token.split('.');
  const forged = JSON.parse(Buffer.from(encoded,'base64url'));
  forged.authProvider = 'local-admin';
  assert.equal(tokens.verifySessionToken(Buffer.from(JSON.stringify(forged)).toString('base64url') + '.' + signature),null);
});

test('local admin sessions restore without a CERT membership row and stop working when the secret is removed', async () => {
  const env = { ADMIN_PASSWORD:'test-secret' };
  const roles = adminModule(env, {
    './profile-store':{ findProfileByUsername() { assert.fail('No membership lookup for local Admin'); } },
    './member-profile-store':{},
  });
  const tokens = sessions();
  const signed = tokens.createSessionToken('Admin',{ authProvider:'local-admin' });
  const handler = load('api/session.js', {
    '../lib/session-token':tokens, '../lib/admin-auth':roles, '../lib/scheduled-testing':cancellationModule('TRUE',roles),
  });
  const req = { method:'GET', headers:{ cookie:tokens.makeSessionCookie(signed.token) } };
  let res = response(); await handler(req,res);
  assert.equal(res.code,200); assert.equal(res.body.isAdmin,true); assert.equal(res.body.cancellation.canceled,true);
  delete env.ADMIN_PASSWORD;
  res = response(); await handler(req,res);
  assert.equal(res.code,403); assert.equal(res.body.authenticated,false);
});

test('directory errors and nonboolean-looking values never grant a personal administrator role', async () => {
  for(const flag of ['FALSE','no','admin','false ',undefined]) assert.equal(adminModule().isAdminProfile({ Admin:flag }),false);
  const roles = adminModule({}, {
    './profile-store':{ findProfileByUsername:async () => ({ ...member,Admin:'TRUE' }) },
    './member-profile-store':{ findMemberProfileByUsername:async () => { throw new Error('Unavailable'); } },
  });
  assert.equal((await roles.resolveSessionProfile({ sub:member.Username })).Admin,'FALSE');
});

test('cancellation reads and writes only B2 on the specified GID and requires booleans', async () => {
  for(const [value,expected] of [['TRUE',true],['FALSE',false],[true,true],[false,false],[' true ',true]]) {
    const cancel = cancellationModule(value);
    assert.deepEqual(plain(await cancel.readTestCancellation()),{ canceled:expected,available:true });
  }
  const writes = [];
  const cancel = cancellationModule('FALSE',adminModule(),writes);
  await cancel.setTestCancellation(true); await cancel.setTestCancellation(false);
  assert.deepEqual(writes,[['224036219','B2',true],['224036219','B2',false]]);
  await assert.rejects(cancel.setTestCancellation('FALSE'),/boolean/);
  for(const unknown of ['', '0', 'perhaps', new Error('Offline')]) {
    assert.deepEqual(plain(await cancellationModule(unknown).readTestCancellationSafely()),{ canceled:null,available:false });
  }
});

function cancellationApi(profile, value = 'FALSE', session = { sub:'VolunteerA' }) {
  const writes = [];
  const roles = { ...adminModule(), resolveSessionProfile:async () => profile };
  const handler = load('api/kill-switch.js', {
    '../lib/session-token':{ SESSION_COOKIE_NAME:'session', parseCookies:() => ({}), verifySessionToken:() => session },
    '../lib/admin-auth':roles, '../lib/scheduled-testing':cancellationModule(value,roles,writes),
  });
  return { writes, async request(method = 'POST', body = { canceled:true }, headers = {}) {
    const res = response();
    await handler({ method, body, headers:{ host:'cert.example.test',origin:'https://cert.example.test',...headers } },res);
    return res;
  } };
}

test('public status is readable, but cancellation writes require an authenticated administrator', async () => {
  const anonymous = cancellationApi(null,'TRUE',null);
  assert.equal((await anonymous.request('GET')).body.canceled,true);
  assert.equal((await anonymous.request()).code,401);
  assert.equal(anonymous.writes.length,0);
  const volunteer = cancellationApi({ ...member,Admin:'FALSE' });
  assert.equal((await volunteer.request('POST',{ canceled:true,Admin:true,isAdmin:true })).code,403);
  assert.equal(volunteer.writes.length,0);
  const admin = cancellationApi({ ...member,Admin:'TRUE' });
  assert.equal((await admin.request()).code,200);
  assert.equal((await admin.request('POST',{ canceled:false,gid:'another-tab',cell:'C9' })).code,200);
  assert.deepEqual(admin.writes,[['224036219','B2',true],['224036219','B2',false]]);
});

test('cancellation rejects strings, malformed bodies, unsupported methods, and cross-site writes', async () => {
  const app = cancellationApi({ Admin:'TRUE' });
  for(const body of ['bad json',null,{}, { canceled:'FALSE' }, { canceled:1 }]) {
    assert.equal((await app.request('POST',body)).code,400);
  }
  assert.equal((await app.request('DELETE')).code,405);
  assert.equal((await app.request('POST',{ canceled:true },{ origin:'https://attacker.example.test' })).code,403);
  assert.equal((await app.request('POST',{ canceled:true },{ 'sec-fetch-site':'cross-site' })).code,403);
  assert.equal(app.writes.length,0);
});

test('failed spreadsheet writes return an unavailable result without claiming the test was changed', async () => {
  const handler = load('api/kill-switch.js', {
    '../lib/session-token':{ SESSION_COOKIE_NAME:'session',parseCookies:() => ({}),verifySessionToken:() => ({ sub:'Admin' }) },
    '../lib/admin-auth':{ resolveSessionProfile:async () => ({ Admin:'TRUE' }),isAdminProfile:() => true },
    '../lib/scheduled-testing':{ setTestCancellation:async () => { throw new Error('private service credential'); } },
  });
  const res = response();
  await handler({ method:'POST',headers:{},body:{ canceled:true } },res);
  assert.equal(res.code,503); assert.equal(res.body.available,false); assert.equal(res.body.canceled,null);
  assert.doesNotMatch(JSON.stringify(res.body),/private service credential/);
});

test('canceled or unconfirmed tests block volunteers but preserve admin access', async () => {
  for(const [value,status,code] of [['TRUE',403,'TEST_CANCELED'],['',503,'TEST_STATUS_UNAVAILABLE']]) {
    const cancel = cancellationModule(value);
    const res = response();
    assert.equal(await cancel.allowScheduledTestAccess({ Admin:'FALSE' },res),false);
    assert.equal(res.code,status); assert.equal(res.body.error.code,code);
    assert.equal(await cancel.allowScheduledTestAccess({ Admin:'TRUE' },response()),true);
  }
  assert.equal(await cancellationModule('FALSE').allowScheduledTestAccess(member,response()),true);
});

test('direct data, form and profile requests are stopped by cancellation before any protected work', async () => {
  for(const file of ['api/data.js','api/forms.js','api/profile.js']) {
    const deps = {
      '../lib/session-token':{ SESSION_COOKIE_NAME:'session',parseCookies:() => ({}),verifySessionToken:() => ({ sub:member.Username }) },
      '../lib/admin-auth':{ resolveSessionProfile:async () => member,isLocalAdminSession:() => false },
      '../lib/scheduled-testing':cancellationModule('TRUE'),
      '../lib/google-sheets':{}, '../lib/google-sheets-write':{}, '../lib/member-profile-store':{},
      '../lib/profile-avatar':{}, '../assets/js/profile-avatars':{},
      '../lib/profile-activity':{},
      '../lib/assignment-status':{}, '../assets/js/siren-schedule':{},
      '../assets/js/siren-access':require('../assets/js/siren-access'),
    };
    const handler = load(file,deps);
    const res = response();
    await handler({ method:file.includes('forms') ? 'POST':'GET',headers:{},query:{ resource:'sirens' },body:{ formType:'signup' } },res);
    assert.equal(res.code,403,file); assert.equal(res.body.error.code,'TEST_CANCELED',file);
  }
});

test('admin can load the map while testing is canceled, and shared Admin submissions retain personal attribution rules', async () => {
  const profile = adminModule().localAdminProfile();
  const deps = {
    '../lib/session-token':{ SESSION_COOKIE_NAME:'session',parseCookies:() => ({}),verifySessionToken:() => ({ sub:'Admin',authProvider:'local-admin' }) },
    '../lib/admin-auth':{ ...adminModule(),resolveSessionProfile:async () => profile },
    '../lib/scheduled-testing':cancellationModule('TRUE'),
    '../lib/google-sheets':{}, '../lib/google-sheets-write':{},
    '../lib/profile-activity':{},
    '../lib/assignment-status':{ loadAssignmentData:async () => ({ sirenRows:[['ID'],['1']],signupRows:[] }),
      buildSirenAvailability:() => ({ values:[['ID'],['1']] }),buildAssignmentStatus:() => ({ canSignup:true }) },
    '../assets/js/siren-schedule':{},
    '../assets/js/siren-access':require('../assets/js/siren-access'),
  };
  const res = response();
  await load('api/data.js',deps)({ method:'GET',headers:{},query:{ resource:'sirens' } },res);
  assert.equal(res.code,200);
  const denied = response();
  await load('api/forms.js',deps)({ method:'POST',headers:{},body:{ formType:'signup' } },denied);
  assert.equal(denied.code,403); assert.match(denied.body.error.message,/personal CERT login/);
});

const privateKey = crypto.generateKeyPairSync('rsa',{ modulusLength:2048 }).privateKey.export({ type:'pkcs8',format:'pem' });
function writerFixture(reply) {
  const calls = [];
  const env = { GOOGLE_SHEET_ID:'test-sheet-id',GOOGLE_SERVICE_ACCOUNT_EMAIL:'test@example.test',GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY:privateKey };
  const writer = load('lib/google-sheets-write.js', {
    './google-sheets':{ requireEnv:key => env[key],getSheetTitleByGid:async gid => {
      assert.equal(gid,'224036219'); return "Password & Kill Switch";
    } },
  },{ process:{ env }, fetch:async (url,options) => {
    calls.push({ url:new URL(String(url)),options });
    return calls.length === 1 ? { ok:true,json:async () => ({ access_token:'test-token',expires_in:3600 }) }
      : { ok:true,status:200,json:async () => reply };
  } });
  return { writer,calls };
}

test('spreadsheet update uses one boolean cell with RAW input and checks Google echoed the saved value', async () => {
  for(const value of [true,false]) {
    const { writer,calls } = writerFixture({ updatedCells:1,updatedData:{ values:[[value]] } });
    assert.equal(await writer.writeBooleanCellByGid('224036219','B2',value),value);
    assert.equal(calls.length,2);
    const { url,options } = calls[1];
    assert.equal(options.method,'PUT');
    assert.equal(decodeURIComponent(url.pathname),"/v4/spreadsheets/test-sheet-id/values/'Password & Kill Switch'!B2");
    assert.equal(url.searchParams.get('valueInputOption'),'RAW');
    assert.equal(url.searchParams.get('includeValuesInResponse'),'true');
    assert.deepEqual(JSON.parse(options.body).values,[[value]]);
  }
  const { writer } = writerFixture({ updatedCells:1,updatedData:{ values:[[false]] } });
  await assert.rejects(writer.writeBooleanCellByGid('224036219','B2',true),/could not be confirmed/);
});

function browser() {
  const elements = new Map(), storage = new Map(), events = [];
  let loads = 0, refreshes = 0;
  const document = { hidden:false,activeElement:null,addEventListener() {} };
  function element(id) {
    if(!elements.has(id)) {
      const classes = new Set();
      elements.set(id,{ value:'',textContent:'',hidden:id === 'test-admin-backdrop',disabled:false,checked:false,inert:id === 'app',
        isConnected:true,attributes:{},style:{},classList:{
          add:val => classes.add(val),remove:val => classes.delete(val),contains:val => classes.has(val),
          toggle(val,on) { if(on) classes.add(val); else classes.delete(val); },
        },
        setAttribute(k,v) { this.attributes[k] = v; },addEventListener() {},getClientRects:() => [1],
        querySelectorAll:() => [],focus() { document.activeElement = this; },
      });
    }
    return elements.get(id);
  }
  document.getElementById = element;
  const ctx = vm.createContext({ document,console:{ warn() {} },
    localStorage:{ getItem:key => storage.get(key) ?? null,setItem:(key,value) => storage.set(key,value) },
    setInterval:() => 1,setTimeout:() => 1,clearTimeout() {},addEventListener() {},
    dispatchEvent:event => events.push(event),CustomEvent:class { constructor(type,options) { this.type = type; this.detail = options.detail; } },
    fetch:async () => { throw new Error('Unexpected fetch'); },
  });
  ctx.window = ctx;
  vm.runInContext(read('assets/js/01-auth-data-loading.js'),ctx);
  vm.runInContext(read('assets/js/11-test-administration.js'),ctx);
  ctx.startLoad = () => { loads++; }; ctx.softRefresh = () => { refreshes++; };
  return { ctx,element,events,get loads() { return loads; },get refreshes() { return refreshes; } };
}
const signIn = (app,isAdmin = false,canceled = false) => app.ctx.completeLogin({
  authenticated:true,username:isAdmin ? 'Admin':'VolunteerA',profile:isAdmin ? { Username:'Admin',Admin:'TRUE' } : member,
  isAdmin,cancellation:{ available:true,canceled },
});

test('anonymous visitors see cancellation on login and the cancellation page stays behind authentication', () => {
  const app = browser();
  app.ctx.setTestCancellationState({ canceled:true,available:true });
  assert.equal(app.element('login-cancellation-notice').hidden,false);
  assert.match(app.element('login-cancellation-notice').textContent,/canceled/);
  assert.equal(app.element('kill-screen').classList.contains('visible'),false);
  assert.equal(app.element('admin-test-button').hidden,true);
  assert.equal(app.loads,0);
});

test('canceled volunteer login shows the cancellation page without loading the map; restore releases it', () => {
  const app = browser(); signIn(app,false,true);
  assert.equal(app.element('login-screen').classList.contains('hidden'),true);
  assert.equal(app.element('kill-screen').classList.contains('visible'),true);
  assert.equal(app.element('app').inert,true);
  assert.equal(app.loads,0); assert.equal(app.events.length,0);
  app.ctx.setTestCancellationState({ canceled:false,available:true });
  assert.equal(app.element('kill-screen').classList.contains('visible'),false);
  assert.equal(app.element('app').inert,false);
  assert.equal(app.loads,1);
  assert.equal(app.events[0].type,'cert:user-ready');
});

test('admins enter the system during cancellation, and logout removes admin controls and returns to login', () => {
  const app = browser(); signIn(app,true,true);
  assert.equal(app.loads,1);
  assert.equal(app.element('kill-screen').classList.contains('visible'),false);
  assert.equal(app.element('admin-test-button').hidden,false);
  assert.equal(app.element('admin-test-notice').hidden,false);
  assert.equal(app.element('app').inert,false);
  app.ctx.expireLocalSession('Logged out.');
  assert.equal(app.element('admin-test-button').hidden,true);
  assert.equal(app.element('test-admin-backdrop').hidden,true);
  assert.equal(app.element('login-screen').classList.contains('hidden'),false);
  assert.equal(app.element('app').inert,true);
  assert.equal(app.ctx.currentUserProfile,null);
});

test('admin uses the regular username field with no advertised administrator login option', () => {
  const app = browser();
  app.element('login-username').value = 'Admin';
  app.ctx.writeLoginStorage('cert_login_attempts:admin',10);
  app.ctx.updateLoginAttempts();
  assert.match(app.element('login-attempts').textContent,/coordinator/);
  assert.doesNotMatch(app.element('login-attempts').textContent,/Better Impact password reset/);
  assert.doesNotMatch(read('index.html'),/admin-login-toggle|Administrator sign in/);
  assert.equal(app.ctx.toggleAdminLogin,undefined);
  app.ctx.rememberLoginUsername('Admin');
  assert.equal(app.ctx.readLoginStorage('cert_remembered_username'),'');
  app.ctx.expireLocalSession('Logged out.');
  assert.equal(app.element('login-username').value,'');
});

test('save sends only the desired boolean and a stale poll cannot overwrite the saved cancellation', async () => {
  const app = browser(); signIn(app,true,false);
  let finishPoll;
  app.ctx.fetch = () => new Promise(resolve => { finishPoll = resolve; });
  const poll = app.ctx.refreshTestCancellationStatus();
  app.element('admin-test-canceled').checked = true;
  app.ctx.changeCancellationDraft();
  app.ctx.fetch = async (url,options) => {
    assert.equal(url,'/api/kill-switch'); assert.equal(options.method,'POST');
    assert.deepEqual(JSON.parse(options.body),{ canceled:true });
    return { ok:true,status:200,json:async () => ({ available:true,canceled:true }) };
  };
  await app.ctx.saveTestCancellation({ preventDefault() {} });
  assert.match(app.element('admin-test-result').textContent,/test is canceled/);
  finishPoll({ ok:true,json:async () => ({ available:true,canceled:false }) });
  await poll;
  assert.equal(app.element('admin-test-notice').hidden,false);
  assert.equal(app.element('admin-test-current-status').textContent,'Scheduled test canceled');
});

test('failed saves never show success, and unavailable status can be recovered without logging out', async () => {
  const app = browser(); signIn(app,true,false);
  app.element('admin-test-canceled').checked = true; app.ctx.changeCancellationDraft();
  app.ctx.fetch = async () => ({ ok:false,status:503,json:async () => ({ error:{ message:'Could not save.' } }) });
  await app.ctx.saveTestCancellation({ preventDefault() {} });
  assert.equal(app.element('admin-test-result').textContent,'Could not save.');
  assert.equal(app.element('admin-test-current-status').textContent,'Scheduled testing enabled');
  const volunteer = browser(); signIn(volunteer,false,false);
  volunteer.ctx.setTestCancellationState(null);
  assert.equal(volunteer.element('kill-screen').classList.contains('visible'),true);
  assert.match(volunteer.element('cancellation-screen-title').textContent,/unavailable/);
  volunteer.ctx.setTestCancellationState({ available:true,canceled:false });
  assert.equal(volunteer.element('kill-screen').classList.contains('visible'),false);
  assert.equal(volunteer.refreshes,1);
});


test('first visit orientation starts before map loading for volunteers and personal admins, including during cancellation', () => {
  for(const isAdmin of [false,true]) for(const canceled of [false,true]){
    const app=browser(),opened=[];
    app.ctx.openTour=options => opened.push(options);
    app.ctx.completeLogin({ authenticated:true,username:'VolunteerA',expiresAt:Date.now()+1800000,
      profile:{ ...member,Admin:isAdmin ? 'TRUE':'FALSE' },isAdmin,orientationRequired:true,orientationStep:2,
      cancellation:{ available:true,canceled } });
    assert.equal(app.loads,0); assert.equal(app.events.length,0);
    assert.equal(app.element('app').inert,true);
    assert.equal(app.element('kill-screen').classList.contains('visible'),false);
    assert.equal(opened[0].required,true); assert.equal(opened[0].step,2);
    app.ctx.orientationRequired=false; app.ctx.applyScheduledTestAccess(true);
    assert.equal(app.loads,(!canceled || isAdmin) ? 1:0);
    assert.equal(app.element('kill-screen').classList.contains('visible'),canceled && !isAdmin);
  }
});
