const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const crypto = require('node:crypto');
const progress = require('../assets/js/achievement-progress');
const root = path.resolve(__dirname,'..');
const read = file => fs.readFileSync(path.join(root,file),'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
function load(file,deps = {},globals = {}) {
  const ctx = { module:{ exports:{} },Buffer,URL,URLSearchParams,process:{ env:{} },console:{ error() {} },
    require(name) { if(name in deps) return deps[name]; if(name === 'node:crypto' || name === 'crypto') return crypto; throw new Error('Unexpected dependency '+name); },...globals };
  vm.runInNewContext(read(file),ctx,{ filename:file }); return ctx.module.exports;
}
const store = load('lib/member-profile-store.js',{ './google-sheets':{} },{ process:{ env:{ SESSION_SECRET:'a-fictional-test-session-key-with-32-characters' } } });
const rules = [
  { 'Badge Name':'CERT-ified Awesome',Emoji:'V',Criteria:'Welcome',Bronze:'N/A',Silver:'N/A',Gold:'N/A',Diamond:'N/A' },
  { 'Badge Name':'First Watch',Emoji:'W',Criteria:'First signup',Bronze:'N/A',Silver:'N/A',Gold:'N/A',Diamond:'N/A' },
  { 'Badge Name':'Explorer',Emoji:'E',Criteria:'Visit different sites',Bronze:'3',Silver:'7',Gold:'12',Diamond:'20' },
  { 'Badge Name':'O.G.',Emoji:'O',Criteria:'At launch',Bronze:'N/A',Silver:'N/A',Gold:'N/A',Diamond:'N/A' },
];
const member = { Username:'VolunteerA',FirstName:'Test',LastName:'Volunteer',EmailAddress:'member@example.test' };
const headers = ['Username','Public Name','Avatar','Email','CERT Class of','Admin','First Login','Most Recent Login',
  'Current Assignment','Assignment Name','Reports Submitted','Total Signups','Unique Sites','Signups Needed','Rank Emoji','Rank Name','Next Rank',
  'CERT-ified Awesome','First Watch','Explorer','O.G.'];
function raw(overrides = {}) { return { Username:member.Username,'Public Name':'Test',Email:member.EmailAddress,Admin:'FALSE',
  'First Login':'','Most Recent Login':'','Reports Submitted':'0','Total Signups':'0','Unique Sites':'0','Signups Needed':'2',
  'Rank Emoji':'N','Rank Name':'New','Next Rank':'Observer','CERT-ified Awesome':'TRUE','First Watch':'FALSE',Explorer:'0','O.G.':'FALSE',...overrides }; }
const rowFor = record => headers.map(h => record[h] ?? '');
const snapshot = record => store.buildPublicMemberProfile(record,rules,{ includeLoginActivity:true });
function activityFixture({ records = [raw()], failWrite = false, failReadAfter = false } = {}) {
  const rows = [[...headers],...records.map(rowFor)];
  const calls = []; let writes = 0,reads = 0;
  const template = Array(headers.length-8).fill('');
  template[2] = '=COUNTIF(X:X,D3)'; template[3] = '=COUNTIF(Y:Y,D3)'; template[4] = '=COUNTUNIQUE(Y:Y)';
  template[5] = '=2-L3'; template[6] = '="N"'; template[7] = '="New"'; template[8] = '="Observer"';
  template[10] = '=L3>0'; template[11] = '=M3'; template[12] = false;
  const api = load('lib/profile-activity.js',{
    './google-sheets':{
      fetchWholeSheetByGid:async gid => { assert.equal(gid,'2127532332'); reads++; if(failReadAfter && writes) throw new Error('Stats offline'); return plain(rows); },
      fetchSheetValues:async (range,options) => { assert.equal(options.valueRenderOption,'FORMULA'); return [[],template]; },
      getSheetTitleByGid:async gid => { assert.equal(gid,'2127532332'); return 'Profiles'; },
    },
    './member-profile-store':{ ...store,fetchBadgeRules:async () => rules,invalidateMemberProfileCache() {} },
    './google-sheets-write':{
      writeRawRanges:async data => {
        calls.push({ type:'update',data:plain(data) }); if(failWrite) throw new Error('Write unavailable');
        writes++;
        for(const change of data) {
          const [,letters,digits] = change.range.match(/!([A-Z]+)(\d+)$/);
          const index = [...letters].reduce((n,c) => n*26+c.charCodeAt(0)-64,0)-1;
          rows[Number(digits)-1][index] = change.values[0][0];
        }
      },
      appendRawProfileRow:async (title,values) => {
        calls.push({ type:'append',title,values:plain(values) }); writes++; rows.push([...values]); return rows.length;
      },
      batchSheetRequests:async requests => {
        calls.push({ type:'initialize',requests:plain(requests) });
        const index = rows.length-1;
        const initial = raw({ Username:rows[index][0],Email:rows[index][3],'Public Name':rows[index][1],
          'First Login':rows[index][6],'Most Recent Login':rows[index][7] });
        rows[index] = rowFor(initial);
      },
    },
  });
  return { api,rows,calls,get reads(){ return reads; } };
}

test('Central login timestamps use the correct winter and summer local time', () => {
  const { api } = activityFixture();
  assert.match(api.centralLoginTimestamp(Date.parse('2026-12-02T18:05:00Z')),/12\/2\/2026, 12:05:00 PM/);
  assert.match(api.centralLoginTimestamp(Date.parse('2026-07-08T17:05:00Z')),/7\/8\/2026, 12:05:00 PM/);
});
test('first credential login writes only H and defers G and the welcome award until orientation', async () => {
  const app = activityFixture();
  const result = await app.api.recordSuccessfulLogin(member,Date.parse('2026-12-02T18:05:00Z'));
  assert.equal(result.orientationRequired,true);
  assert.equal(result.progress,null);
  assert.equal(app.rows[1][6],'');
  assert.equal(app.rows[1][7],'12/2/2026, 12:05:00 PM');
  assert.deepEqual(app.calls[0].data.map(c => c.range),["'Profiles'!H2"]);
  const finished = await app.api.completeVolunteerOrientation(member,Date.parse('2026-12-02T18:09:00Z'));
  assert.equal(finished.orientationRequired,false);
  assert.equal(finished.progress.before.firstLogin,'');
  assert.equal(finished.progress.after.firstLogin,'12/2/2026, 12:09:00 PM');
  assert.equal(finished.progress.after.mostRecentLogin,'12/2/2026, 12:05:00 PM');
  const events = progress.eventsFor(finished.progress);
  assert.deepEqual(events.map(e => e.type),['badge-earned']);
  assert.equal(events[0].badge.name,'CERT-ified Awesome');
  assert.equal((await app.api.completeVolunteerOrientation(member)).progress,null);
});
test('repeat sign ins overwrite only H and do not require orientation', async () => {
  const app = activityFixture({ records:[raw({ 'First Login':'11/1/2026, 9:00:00 AM' })] });
  const result = await app.api.recordSuccessfulLogin(member,Date.parse('2026-12-02T18:05:00Z'));
  assert.equal(result.orientationRequired,false);
  assert.equal(result.progress,null);
  assert.equal(app.rows[1][6],'11/1/2026, 9:00:00 AM');
  assert.deepEqual(app.calls[0].data.map(c => c.range),["'Profiles'!H2"]);
});
test('repeated and simultaneous sign ins cannot skip orientation while G is blank', async () => {
  const app = activityFixture();
  const [first,second] = await Promise.all([
    app.api.recordSuccessfulLogin({ ...member,Username:'volunteera' },Date.parse('2026-12-02T18:05:00Z')),
    app.api.recordSuccessfulLogin(member,Date.parse('2026-12-02T18:06:00Z')),
  ]);
  assert.equal(first.orientationRequired,true); assert.equal(second.orientationRequired,true);
  assert.equal(app.rows[1][6],'');
  assert.equal(app.rows[1][7],'12/2/2026, 12:06:00 PM');
  assert.equal(app.rows.length,2);
});
test('a missing username creates one nonadmin profile with G blank and latest login in H', async () => {
  const app = activityFixture({ records:[raw({ Username:'SomeoneElse',Admin:'TRUE','O.G.':'TRUE' })] });
  const result = await app.api.recordSuccessfulLogin(member,Date.parse('2026-12-02T18:05:00Z'));
  const append = app.calls.find(c => c.type === 'append');
  assert.equal(append.title,'Profiles'); assert.equal(append.values[0],member.Username);
  assert.equal(append.values[5],false); assert.equal(append.values[6],'');
  assert.equal(append.values[7],'12/2/2026, 12:05:00 PM');
  assert.equal(append.values[3],member.EmailAddress);
  assert.equal(result.orientationRequired,true); assert.equal(result.progress,null);
  assert.ok(app.calls.some(c => c.type === 'initialize'));
});
test('an orientation save failure leaves G blank so the volunteer can retry without unlocking the app', async () => {
  const app = activityFixture({ failWrite:true });
  await assert.rejects(app.api.completeVolunteerOrientation(member),/Write unavailable/);
  assert.equal(app.rows[1][6],'');
});

test('new profile setup copies formulas and structure while avoiding donor admin access and manual awards', () => {
  const { api } = activityFixture();
  const template = { row:3,formulas:Array(headers.length-8).fill('') };
  template.formulas[3] = '=COUNTIF(X:X,D3)';
  template.formulas[12] = true; // donor O.G. award must not be inherited
  const requests = plain(api.newProfileRequests(50,template,headers,rules));
  const copies = requests.filter(r => r.copyPaste).map(r => r.copyPaste);
  assert.ok(copies.some(c => c.pasteType === 'PASTE_FORMULA'));
  assert.ok(copies.every(c => c.pasteType !== 'PASTE_NORMAL'));
  assert.ok(copies.filter(c => c.pasteType === 'PASTE_FORMULA').every(c => c.source.startColumnIndex >= 8));
  const og = requests.find(r => r.updateCells?.range.startColumnIndex === headers.indexOf('O.G.'));
  assert.equal(og.updateCells.rows[0].values[0].userEnteredValue.boolValue,false);
  const signup = requests.find(r => r.updateCells?.range.startColumnIndex === headers.indexOf('Total Signups'));
  assert.match(signup.updateCells.rows[0].values[0].userEnteredValue.formulaValue,/IF\(D50="",0,/);
  const cert = requests.find(r => r.updateCells?.range.startColumnIndex === headers.indexOf('CERT-ified Awesome'));
  assert.equal(cert.updateCells.rows[0].values[0].userEnteredValue.formulaValue,'=G50<>""');
});
test('the shared Admin account never reads or writes volunteer login activity', async () => {
  const app = activityFixture();
  for(const Username of ['Admin','ADMIN','admin']) assert.equal(await app.api.recordSuccessfulLogin({ Username }),null);
  assert.equal(app.reads,0); assert.equal(app.calls.length,0);
});
test('unexpected login columns and failed logging do not silently succeed', async () => {
  const app = activityFixture(); app.rows[0][6] = 'Current Assignment';
  await assert.rejects(app.api.recordSuccessfulLogin(member),/login columns/);
  assert.equal(app.calls.length,0);
  await assert.rejects(activityFixture({ failWrite:true }).api.recordSuccessfulLogin(member),/Write unavailable/);
});
test('snapshots capture real changes, and delayed or unavailable stats remain separate from a successful write', async () => {
  const app = activityFixture();
  const before = await app.api.beginProfileAction(member,'signup');
  app.rows[1][headers.indexOf('Total Signups')] = '1';
  app.rows[1][headers.indexOf('First Watch')] = 'TRUE';
  app.rows[1][headers.indexOf('Signups Needed')] = '1';
  const result = await app.api.finishProfileAction(before,member.Username);
  assert.equal(result.status,'complete');
  assert.equal(result.before.totalSignups,0); assert.equal(result.after.totalSignups,1);
  assert.deepEqual(progress.eventsFor(result).map(e => e.type),['badge-earned','rank-progress']);
  const pending = await app.api.finishProfileAction(await app.api.beginProfileAction(member,'report'),member.Username);
  assert.equal(pending.status,'pending');
  const unavailable = activityFixture({ failReadAfter:true });
  await unavailable.api.recordSuccessfulLogin(member);
  const state = await unavailable.api.beginProfileAction(member,'signup');
  assert.equal(state.status,'unavailable'); assert.equal(state.before,null);
});

test('all badges are sequential and rank progress is last', () => {
  const before = snapshot(raw({ 'First Login':'already','Total Signups':'1','Signups Needed':'1',Explorer:'2' }));
  const after = snapshot(raw({ 'First Login':'already','Total Signups':'2','Signups Needed':'2','Rank Name':'Observer','Next Rank':'Spotter',
    'First Watch':'TRUE',Explorer:'3','O.G.':'TRUE' }));
  const events = progress.eventsFor({ before,after,action:'signup' });
  assert.deepEqual(events.map(e => e.type),['badge-earned','badge-tier','badge-earned','rank-up']);
  assert.equal(events[1].after.tier,'bronze');
  assert.equal(events.at(-1).after.rankName,'Observer');
  assert.equal(events.at(-1).stages[0].to,100);
  assert.equal(events.at(-1).stages.at(-1).to,50);
});
test('partial badge progress visibly increases the ring without claiming a tier was earned', () => {
  const before = snapshot(raw({ Explorer:'1' })),after = snapshot(raw({ Explorer:'2' }));
  const [event] = progress.eventsFor({ before,after,action:'signup' });
  assert.equal(event.type,'badge-progress');
  assert.ok(event.stages[0].to > event.stages[0].from);
  assert.equal(event.stages[0].target,3);
  assert.equal(event.after.unlocked,false);
});
test('multiple tiers crossed in one action animate each threshold before the remaining progress', () => {
  const before = snapshot(raw({ Explorer:'2' })),after = snapshot(raw({ Explorer:'15' }));
  const [event] = progress.eventsFor({ before,after });
  assert.equal(event.after.tier,'gold');
  assert.deepEqual(event.stages.slice(0,-1).map(s => s.target),[3,7,12]);
  assert.ok(event.stages.every(s => s.from >= 0 && s.to <= 100));
  assert.equal(event.stages.at(-1).target,20);
});
test('reporting celebrates badges without rank cards; old awards and declines are ignored', () => {
  const before = snapshot(raw({ 'First Login':'already',Explorer:'20','O.G.':'TRUE' }));
  const after = snapshot(raw({ 'First Login':'already',Explorer:'19','O.G.':'TRUE','First Watch':'TRUE' }));
  const events = progress.eventsFor({ before,after,action:'report' });
  assert.deepEqual(events.filter(e => e.badge).map(e => e.badge.name),['First Watch']);
  assert.equal(events.some(e => e.type.startsWith('rank')),false);
  assert.deepEqual(progress.eventsFor({ before,after:before }),[]);
  assert.deepEqual(progress.eventsFor({ before,after:{ ...after,profileId:'someone-else' } }),[]);
});
test('custom or completed ranks do not invent a next rank', () => {
  const p = snapshot(raw({ 'Total Signups':'50','Signups Needed':'','Rank Name':'Vanguard','Next Rank':'null' }));
  assert.deepEqual(progress.rankProgress(p),{ percent:100,value:50,target:null,label:'Current rank complete' });
  assert.equal(progress.ready(p,{ totalSignups:51 }),false);
});

function response() {
  return { headers:{},setHeader(k,v){ this.headers[k]=v; },status(code){ this.code=code;return this; },json(body){ this.body=plain(body);return this; } };
}
test('login creates activity only after successful Better Impact authentication and before issuing the session', async () => {
  for(const accepted of [false,true]){
    const calls = [];
    const handler = load('api/login.js',{
      '../lib/better-impact-auth':{ verifyBetterImpactCredentials:async () => { calls.push('authenticate');return { status:200,authenticated:accepted }; } },
      '../lib/admin-auth':{ ADMIN_USERNAME:'Admin',resolveSessionProfile:async () => null,isAdminProfile:() => false },
      '../lib/profile-activity':{ recordSuccessfulLogin:async profile => { calls.push('record'); assert.equal(profile.Username,'NewVolunteer');return { orientationRequired:true,firstLogin:true,progress:null }; } },
      '../lib/session-token':{ createSessionToken:() => { calls.push('session');return { token:'signed',expiresAt:1 }; },makeSessionCookie:() => 'cookie' },
      '../lib/scheduled-testing':{ readTestCancellationSafely:async () => ({ available:true,canceled:false }) },
    });
    const res = response();
    await handler({ method:'POST',body:{ username:'NewVolunteer',password:'fictional' } },res);
    assert.equal(res.code,accepted ? 200:401);
    assert.deepEqual(calls,accepted ? ['authenticate','record','session']:['authenticate']);
    if(accepted) { assert.equal(res.body.progress,null); assert.equal(res.body.orientationRequired,true); }
  }
});
test('restoring an authenticated session reads the profile without treating refresh as a new login', async () => {
  const calls = [];
  const handler = load('api/session.js',{
    '../lib/admin-auth':{ resolveSessionProfile:async () => { calls.push('profile');return member; },isAdminProfile:() => false },
    '../lib/session-token':{ SESSION_COOKIE_NAME:'session',parseCookies:() => ({}),verifySessionToken:() => ({ sub:member.Username,exp:1 }) },
    '../lib/scheduled-testing':{ readTestCancellationSafely:async () => ({ available:true,canceled:false }) },
  });
  const res = response(); await handler({ method:'GET',headers:{} },res);
  assert.equal(res.code,200); assert.deepEqual(calls,['profile']); assert.equal(res.body.progress,undefined);
});
test('signup saves between the before and after snapshots and still returns success if after stats are delayed', async () => {
  const calls = [];
  const handler = load('api/forms.js',{
    '../lib/session-token':{ SESSION_COOKIE_NAME:'session',parseCookies:() => ({}),verifySessionToken:() => ({ sub:member.Username }) },
    '../lib/admin-auth':{ resolveSessionProfile:async () => member,isLocalAdminSession:() => false,isAdminProfile:() => false },
    '../lib/scheduled-testing':{ allowScheduledTestAccess:async () => true },
    '../lib/google-sheets':{},
    '../lib/google-sheets-write':{ isWriteConfigurationPresent:() => true,appendSheetRow:async () => { calls.push('save');return { updatedRows:1 }; } },
    '../lib/profile-activity':{ beginProfileAction:async () => { calls.push('before');return {}; },finishProfileAction:async () => { calls.push('after');return { status:'pending' }; } },
    '../lib/assignment-status':{
      loadAssignmentData:async () => ({ sirenRows:[['ID'],['1','Main Street']],signupRows:[],reportRows:[] }),
      buildAssignmentStatus:() => ({ schedule:{ signupOpen:true,signupTestDate:'2026-12-02' } }),
      buildSirenAvailability:() => ({ values:[['ID'],['1','','','','','','','','Yes']] }),
    },
    '../assets/js/siren-schedule':{},
    '../assets/js/siren-access':require('../assets/js/siren-access'),
  },{ process:{ env:{ SIREN_SHEET_NAME:'Siren Locations' } } });
  const res = response();
  await handler({ method:'POST',headers:{},body:{ formType:'signup',sirenId:'1' } },res);
  assert.equal(res.code,201,JSON.stringify(res.body)); assert.deepEqual(calls,['before','save','after']); assert.equal(res.body.progress.status,'pending');
});

test('profile writes keep usernames literal and target only the intended login ranges', async () => {
  const calls=[];
  const env={ GOOGLE_SHEET_ID:'sheet',GOOGLE_SERVICE_ACCOUNT_EMAIL:'service@example.test',GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY:'fake-key' };
  const writer=load('lib/google-sheets-write.js',{
    crypto:{ createSign(){ return { update(){ return this; },end(){ return this; },sign(){ return 'signature'; } }; } },
    './google-sheets':{ requireEnv:key => env[key] },
  },{
    process:{ env },
    fetch:async (url,options) => {
      calls.push({ url:String(url),options });
      if(calls.length === 1) return { ok:true,json:async () => ({ access_token:'test-token' }) };
      return { ok:true,json:async () => calls.length === 2 ? { updates:{ updatedRows:1,updatedRange:"'Profiles'!A15:H15" } } : { totalUpdatedCells:1 } };
    },
  });
  const username='=HYPERLINK("bad")';
  assert.equal(await writer.appendRawProfileRow('Profiles',[username,'Name','V','email@example.test','',false,'first','last']),15);
  await writer.writeRawRanges([{ range:"'Profiles'!H15",values:[['new last']] }]);
  assert.match(calls[1].url,/valueInputOption=RAW/);
  assert.deepEqual(JSON.parse(calls[1].options.body).values[0],[username,'Name','V','email@example.test','',false,'first','last']);
  assert.equal(JSON.parse(calls[2].options.body).valueInputOption,'RAW');
  assert.deepEqual(JSON.parse(calls[2].options.body).data,[{ range:"'Profiles'!H15",values:[['new last']] }]);
});
test('a new profile can restore its session using the username on Profiles even without a roster row', async () => {
  const roles=load('lib/admin-auth.js',{
    './profile-store':{ findProfileByUsername:async () => null },
    './member-profile-store':{ findMemberProfileByUsername:async () => ({ Username:'NewVolunteer','Public Name':'NewVolunteer',Email:'',Admin:'FALSE' }) },
  });
  const profile=await roles.resolveSessionProfile({ sub:'NewVolunteer' });
  assert.equal(profile.Username,'NewVolunteer');assert.equal(profile.Admin,'FALSE');assert.equal(profile.EmailAddress,'');
});
test('failed login recording prevents a new signed session from being issued', async () => {
  const handler=load('api/login.js',{
    '../lib/better-impact-auth':{ verifyBetterImpactCredentials:async () => ({ status:200,authenticated:true }) },
    '../lib/admin-auth':{ ADMIN_USERNAME:'Admin',resolveSessionProfile:async () => member },
    '../lib/profile-activity':{ recordSuccessfulLogin:async () => { throw new Error('Logging unavailable'); } },
    '../lib/session-token':{ createSessionToken(){ assert.fail('No session before successful recording'); } },
    '../lib/scheduled-testing':{},
  });
  const res=response();await handler({ method:'POST',body:{ username:member.Username,password:'fictional' } },res);
  assert.equal(res.code,502);assert.equal(res.headers['Set-Cookie'],undefined);
});
test('report submission captures its own before and after rather than reusing the signup snapshot', async () => {
  const calls=[];
  const handler=load('api/forms.js',{
    '../lib/session-token':{ SESSION_COOKIE_NAME:'session',parseCookies:() => ({}),verifySessionToken:() => ({ sub:member.Username }) },
    '../lib/admin-auth':{ resolveSessionProfile:async () => member,isLocalAdminSession:() => false },
    '../lib/scheduled-testing':{ allowScheduledTestAccess:async () => true },
    '../lib/google-sheets':{},
    '../lib/google-sheets-write':{ isWriteConfigurationPresent:() => true,appendSheetRow:async () => { calls.push('report saved');return {}; } },
    '../lib/profile-activity':{
      beginProfileAction:async (profile,action) => { calls.push(action+' before');return { action }; },
      finishProfileAction:async (state,username) => { assert.equal(username,member.Username);calls.push(state.action+' after');return { action:state.action,status:'complete' }; },
    },
    '../lib/assignment-status':{
      loadAssignmentData:async () => ({ sirenRows:[['ID'],['1','Main Street']],signupRows:[],reportRows:[] }),
      buildAssignmentStatus:() => ({ reportAvailable:true,reportAssignment:{ id:'1',testDate:'2026-12-02' } }),
    },
    '../assets/js/siren-schedule':require('../assets/js/siren-schedule'),
    '../assets/js/siren-access':require('../assets/js/siren-access'),
  },{ process:{ env:{ SIREN_SHEET_NAME:'Siren Locations' } } });
  const res=response();
  await handler({ method:'POST',headers:{},body:{ formType:'report',sirenId:'1',observationDate:'2026-12-02',heardSiren:'Yes',damageOverall:'No' } },res);
  assert.equal(res.code,201,JSON.stringify(res.body));
  assert.deepEqual(calls,['report before','report saved','report after']);assert.equal(res.body.progress.action,'report');
});
test('login timestamps are excluded from other members public profiles and included only in owner snapshots', () => {
  const record=raw({ 'First Login':'private first','Most Recent Login':'private last' });
  const shared=store.buildPublicMemberProfile(record,rules);
  const own=snapshot(record);
  assert.equal(shared.firstLogin,undefined);assert.equal(shared.mostRecentLogin,undefined);
  assert.equal(own.firstLogin,'private first');assert.equal(own.mostRecentLogin,'private last');
});
test('returning volunteers still record their login without queuing welcome celebrations again', async () => {
  const handler=load('api/login.js',{
    '../lib/better-impact-auth':{ verifyBetterImpactCredentials:async () => ({ status:200,authenticated:true }) },
    '../lib/admin-auth':{ ADMIN_USERNAME:'Admin',resolveSessionProfile:async () => member,isAdminProfile:() => false },
    '../lib/profile-activity':{ recordSuccessfulLogin:async () => ({ firstLogin:false,progress:{ id:'do-not-replay' } }) },
    '../lib/session-token':{ createSessionToken:() => ({ token:'signed',expiresAt:1 }),makeSessionCookie:() => 'cookie' },
    '../lib/scheduled-testing':{ readTestCancellationSafely:async () => ({ available:true,canceled:false }) },
  });
  const res=response();await handler({ method:'POST',body:{ username:member.Username,password:'fictional' } },res);
  assert.equal(res.code,200);assert.equal(res.body.progress,null);
});


test('simultaneous orientation finishes preserve one first date and one welcome celebration',async () => {
  const app=activityFixture();
  const results=await Promise.all([
    app.api.completeVolunteerOrientation(member,Date.parse('2026-12-02T18:05:00Z')),
    app.api.completeVolunteerOrientation(member,Date.parse('2026-12-02T18:06:00Z')),
  ]);
  assert.equal(results.filter(r => r.progress).length,1);
  assert.equal(app.rows[1][6],'12/2/2026, 12:05:00 PM');
  assert.equal(app.calls.filter(c => c.type==='update').length,1);
});
