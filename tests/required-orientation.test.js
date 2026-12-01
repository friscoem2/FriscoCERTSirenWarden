const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const root = path.resolve(__dirname,'..');
const read = file => fs.readFileSync(path.join(root,file),'utf8');
function load(file,deps = {},globals = {}) {
  const ctx = { module:{ exports:{} },Buffer,process:{ env:{ SESSION_SECRET:'a-fictional-test-key-for-orientation-32-characters' } },console:{ error() {} },
    require(name){ if(name in deps) return deps[name]; if(['crypto','node:crypto'].includes(name)) return crypto; throw new Error(name); },...globals };
  vm.runInNewContext(read(file),ctx); return ctx.module.exports;
}
function response(){ return { headers:{},setHeader(k,v){ this.headers[k] = v; },status(code){ this.code=code; return this; },json(body){ this.body=body; return this; } }; }
function fixture(){
  const tokens = load('lib/session-token.js');
  let cookie = tokens.makeSessionCookie(tokens.createSessionToken('VolunteerA',{ orientationStep:0 }).token);
  let complete = false,writes = 0;
  const handler = load('api/orientation.js',{
    '../lib/session-token':tokens,
    '../lib/admin-auth':{ resolveSessionProfile:async () => ({ Username:'VolunteerA',OrientationRequired:!complete }),isLocalAdminSession:() => false },
    '../lib/profile-activity':{ completeVolunteerOrientation:async () => { writes++; complete=true; return { orientationRequired:false,progress:{ id:'welcome' } }; } },
  });
  return { tokens,get cookie(){ return cookie; },get writes(){ return writes; },async request(body,{ method='POST',useCookie=cookie,headers={} } = {}){
    const res=response(); await handler({ method,headers:{ cookie:useCookie,...headers },body },res);
    if(res.headers['Set-Cookie']) cookie = res.headers['Set-Cookie'];
    return res;
  } };
}
test('orientation requires seven server acknowledged steps before the welcome write and survives a reloaded session',async () => {
  const app=fixture();
  assert.equal((await app.request({ step:7 })).code,409);
  assert.equal(app.writes,0);
  for(let step=1;step<=7;step++){
    const res = await app.request({ step });
    assert.equal(res.code,200);
    assert.equal(res.body.orientationRequired,step!==7);
    assert.equal(app.writes,step===7 ? 1:0);
    const payload = app.tokens.verifySessionToken(app.tokens.parseCookies(app.cookie).cert_session);
    assert.equal(payload.orientationStep,step);
    assert.match(app.cookie,/HttpOnly/);
    if(step===2){
      assert.equal((await app.request({ step:7 })).code,409);
      assert.equal((await app.request({ step:2 })).code,200); // Retry after a lost response.
    }
  }
  assert.equal((await app.request({ step:7 })).body.progress,null);
  assert.equal(app.writes,1);
});
test('orientation rejects invalid steps, altered cookies, cross site requests and missing sessions without writing',async () => {
  const app=fixture();
  for(const step of [0,8,-1,1.5,'7',null]) assert.equal((await app.request({ step })).code,409);
  assert.equal((await app.request(null)).code,409);
  assert.equal((await app.request({ step:1 },{ useCookie:'' })).code,401);
  assert.equal((await app.request({ step:1 },{ useCookie:app.cookie.replace('cert_session=','cert_session=altered') })).code,401);
  assert.equal((await app.request({ step:1 },{ headers:{ 'sec-fetch-site':'cross-site' } })).code,403);
  assert.equal((await app.request({ step:1 },{ method:'GET' })).code,405);
  assert.equal(app.writes,0);
});
test('protected access requires orientation even for personal administrators and does not read cancellation first',async () => {
  let reads=0;
  const access=load('lib/scheduled-testing.js',{
    './google-sheets':{ readCellByGid:async () => { reads++; return 'FALSE'; } },
    './google-sheets-write':{},'./admin-auth':{ isAdminProfile:p => p.Admin==='TRUE' },
  });
  for(const Admin of ['TRUE','FALSE']){
    const res=response();
    assert.equal(await access.allowScheduledTestAccess({ Admin,OrientationRequired:true },res),false);
    assert.equal(res.code,403); assert.equal(res.body.error.code,'ORIENTATION_REQUIRED');
  }
  assert.equal(reads,0);
  assert.equal(await access.allowScheduledTestAccess({ Admin:'TRUE',OrientationRequired:false },response()),true);
});
test('session restoration returns required orientation and its signed step without recording another login',async () => {
  const handler=load('api/session.js',{
    '../lib/session-token':{ SESSION_COOKIE_NAME:'session',parseCookies:() => ({}),verifySessionToken:() => ({ sub:'VolunteerA',exp:100,orientationStep:4 }) },
    '../lib/admin-auth':{ resolveSessionProfile:async () => ({ Username:'VolunteerA',OrientationRequired:true }),isAdminProfile:() => false },
    '../lib/scheduled-testing':{ readTestCancellationSafely:async () => ({ available:true,canceled:false }) },
  });
  const res=response(); await handler({ method:'GET',headers:{} },res);
  assert.equal(res.code,200); assert.equal(res.body.orientationRequired,true); assert.equal(res.body.orientationStep,4);
  assert.equal(res.body.progress,undefined);
});
