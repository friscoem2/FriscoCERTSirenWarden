const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const avatars = require('../assets/js/profile-avatars');
const root = path.resolve(__dirname,'..');
const read = file => fs.readFileSync(path.join(root,file),'utf8');
const plain = value => JSON.parse(JSON.stringify(value));
function load(file,deps = {},globals = {}){
  const ctx = { module:{ exports:{} },URL,console:{ error(){},warn(){} },
    require(name){ if(name in deps) return deps[name]; throw new Error('Unexpected dependency '+name); },...globals };
  vm.runInNewContext(read(file),ctx,{ filename:file }); return ctx.module.exports;
}
function response(){ return { headers:{},setHeader(k,v){ this.headers[k]=v; },status(code){ this.code=code; return this; },json(body){ this.body=plain(body); return this; } }; }
const volunteer={ Username:'VolunteerA',Admin:'FALSE' };
function writerFixture({ rows = [['Username','Public Name','Avatar','Email','Admin'],['Other','Other','📻','other@example.test',true],['VolunteerA','Alex','🧑‍🚒','alex@example.test',false]],fail=false,echo=true } = {}){
  const writes=[],invalidations=[];
  const writer=load('lib/profile-avatar.js',{
    './google-sheets':{ fetchWholeSheetByGid:async gid => { assert.equal(gid,'2127532332'); return rows; },getSheetTitleByGid:async gid => { assert.equal(gid,'2127532332'); return "Member's Profiles"; } },
    './google-sheets-write':{ writeRawRanges:async data => { writes.push(plain(data)); if(fail) throw new Error('Google offline'); return { totalUpdatedCells:1,responses:[{ updatedData:{ values:[[echo ? data[0].values[0][0]:'wrong']] } }] }; } },
    './member-profile-store':{ invalidateMemberProfileCache:() => invalidations.push(true) },
    '../assets/js/profile-avatars':avatars,
  });
  return { writer,writes,invalidations,rows };
}
test('all sixteen requested emojis are organized into the four exact categories',() => {
  assert.deepEqual(avatars.categories.map(c => c.name),['Weather','Alerts & warnings','Comms & navigation','Gear & tools']);
  assert.deepEqual(avatars.categories.map(c => c.options.map(o => o.emoji)),[
    ['🌪️','⛈️','🌩️','🌧️'],['🚨','⚠️','🔊','📢'],['📻','🛰️','📍','🗺️'],['🦺','🔦','🧯','🛠️'],
  ]);
  assert.equal(avatars.isAllowed('🧑‍🚒'),false); assert.equal(avatars.isAllowed('<img>'),false);
});
test('each allowed avatar replaces only C on the exact authenticated username row and clears cached profiles',async () => {
  for(const avatar of avatars.categories.flatMap(c => c.options.map(o => o.emoji))){
    const app=writerFixture(),before=plain(app.rows);
    assert.equal(await app.writer.saveProfileAvatar(' vOLUNTEERa ',avatar),avatar);
    assert.deepEqual(app.writes,[[{ range:"'Member''s Profiles'!C3",values:[[avatar]] }]]);
    assert.equal(app.invalidations.length,1);
    assert.deepEqual(app.rows,before);
  }
});
test('invalid choices, missing or duplicate usernames, and a moved Avatar column never write cells',async () => {
  for(const rows of [
    [['Username','Public Name','Avatar'],['Other','Name','📻']],
    [['Username','Public Name','Avatar'],['VolunteerA'],['volunteera']],
    [['Username','Avatar','Public Name'],['VolunteerA']],
  ]){
    const app=writerFixture({ rows });
    await assert.rejects(app.writer.saveProfileAvatar('VolunteerA','📻'));
    assert.equal(app.writes.length,0);
  }
  const app=writerFixture(); await assert.rejects(app.writer.saveProfileAvatar('VolunteerA','=BAD()'));
  assert.equal(app.writes.length,0);
});
test('failed or unconfirmed sheet writes do not claim an avatar was saved',async () => {
  await assert.rejects(writerFixture({ fail:true }).writer.saveProfileAvatar('VolunteerA','📻'),/Google offline/);
  const app=writerFixture({ echo:false });
  await assert.rejects(app.writer.saveProfileAvatar('VolunteerA','📻'),/could not be confirmed/);
  assert.equal(app.invalidations.length,1);
});
function apiFixture({ session = { sub:volunteer.Username },profile=volunteer,allowed=true,localAdmin=false,fail=false } = {}){
  const writes=[];
  const handler=load('api/profile.js',{
    '../lib/session-token':{ SESSION_COOKIE_NAME:'session',parseCookies:() => ({}),verifySessionToken:() => session,clearSessionCookie:() => 'cleared' },
    '../lib/member-profile-store':{ getPublicMemberProfileByUsername:async () => ({ profileId:'own',avatar:'📻' }) },
    '../lib/admin-auth':{ resolveSessionProfile:async () => profile,isLocalAdminSession:() => localAdmin },
    '../lib/scheduled-testing':{ allowScheduledTestAccess:async (p,res) => { if(allowed) return true; res.status(403).json({ error:{ code:'ORIENTATION_REQUIRED' } }); return false; } },
    '../lib/profile-avatar':{ saveProfileAvatar:async (...args) => { writes.push(args); if(fail) throw new Error('secret writer error'); return args[1]; } },
    '../assets/js/profile-avatars':avatars,
  });
  return { writes,async request(body,{ method='PATCH',headers={},query={} } = {}){
    const res=response(); await handler({ method,headers,query,body },res); return res;
  } };
}
test('profile PATCH takes its identity from the session, including for personal admins, and GET still works',async () => {
  for(const Admin of ['FALSE','TRUE']){
    const app=apiFixture({ profile:{ ...volunteer,Admin } });
    const saved=await app.request({ avatar:'🌪️' });
    assert.equal(saved.code,200); assert.deepEqual(saved.body,{ avatar:'🌪️' });
    assert.deepEqual(app.writes,[[volunteer.Username,'🌪️']]);
    assert.equal((await app.request(null,{ method:'GET' })).code,200);
  }
});
test('avatar writes require authentication, completed orientation and a personal profile',async () => {
  for(const [options,code] of [[{ session:null },401],[{ profile:null },403],[{ allowed:false },403],[{ localAdmin:true },403]]){
    const app=apiFixture(options); assert.equal((await app.request({ avatar:'📻' })).code,code);
    assert.equal(app.writes.length,0);
  }
});
test('PATCH rejects arbitrary avatars, changes to other fields or users, malformed input and cross site requests',async () => {
  const app=apiFixture();
  for(const body of [null,[],{},'{bad','null',{ avatar:'bad' },{ avatar:'📻',username:'SomeoneElse' },{ avatar:'📻',Admin:true }]){
    assert.equal((await app.request(body)).code,400);
  }
  assert.equal((await app.request({ avatar:'📻' },{ query:{ id:'someone-else' } })).code,400);
  assert.equal((await app.request({ avatar:'📻' },{ headers:{ 'sec-fetch-site':'cross-site' } })).code,403);
  assert.equal((await app.request({ avatar:'📻' },{ headers:{ origin:'https://attacker.test',host:'cert.test' } })).code,403);
  assert.equal((await app.request({ avatar:'📻' },{ method:'POST' })).code,405);
  assert.equal(app.writes.length,0);
  assert.equal((await app.request(JSON.stringify({ avatar:'📻' }),{ headers:{ origin:'https://cert.test',host:'CERT.test' } })).code,200);
});
test('a failed avatar PATCH returns a retry message without private error details',async () => {
  const res=await apiFixture({ fail:true }).request({ avatar:'📻' });
  assert.equal(res.code,500); assert.match(res.body.error.message,/try again/); assert.doesNotMatch(JSON.stringify(res.body),/secret/);
});
function browser(){
  const nodes=new Map(),events={};
  const document={ body:{ style:{} },activeElement:null,querySelectorAll:() => [],addEventListener(name,fn){ (events[name] ||= []).push(fn); } };
  function el(id){
    if(!nodes.has(id)){
      const classes=new Set();
      nodes.set(id,{ id,hidden:false,disabled:false,textContent:'',innerHTML:'',attributes:{},style:{ setProperty(){} },
        classList:{ add:n => classes.add(n),remove:n => classes.delete(n),contains:n => classes.has(n) },
        setAttribute(k,v){ this.attributes[k]=v; },focus(){ document.activeElement=this; },scrollIntoView(){},
        querySelector:() => null,querySelectorAll:() => [],
      });
    }
    return nodes.get(id);
  }
  document.getElementById=el;
  const requests=[],menus=[];
  const ctx=vm.createContext({ document,CertProfileAvatars:avatars,currentUserProfile:{ ...volunteer },innerHeight:800,
    requestAnimationFrame:fn => fn(),addEventListener(){},removeEventListener(){},
    esc:value => String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),
    updateMemberProfileMenuSummary:p => menus.push(plain(p)),
    fetch:async (url,options) => { requests.push({ url,options }); return { ok:true,status:200,json:async () => ({ avatar:JSON.parse(options.body).avatar }) }; },
    console:{ warn(){} },
  });
  ctx.window=ctx;
  vm.runInContext(read('assets/js/09-member-profile.js'),ctx);
  const profile={ profileId:'own',publicName:'Alex',avatar:'🧑‍🚒',badges:[] };
  ctx.updateOwnMemberProfileSnapshot(profile); ctx.renderMemberProfile(profile);
  return { ctx,el,events,requests,menus,profile };
}
test('only the owner profile has a pencil, the picker has labeled categories, and the green dot is removed',() => {
  const app=browser(),html=app.el('member-profile-content').innerHTML;
  assert.match(html,/Edit profile emoji/); assert.match(html,/mp-avatar-picker/);
  for(const category of avatars.categories) assert.ok(html.includes(category.name.replace('&','&amp;')));
  assert.equal([...html.matchAll(/name="profile-avatar"/g)].length,16);
  assert.doesNotMatch(html,/mp-online-dot/);
  assert.doesNotMatch(read('assets/css/09-member-profile.css'),/mp-online-dot/);
  app.ctx.renderMemberProfile({ ...app.profile,profileId:'other' });
  assert.doesNotMatch(app.el('member-profile-content').innerHTML,/mp-avatar-edit|mp-avatar-picker/);
  app.ctx.currentUserProfile.AuthProvider='local-admin'; app.ctx.renderMemberProfile(app.profile);
  assert.doesNotMatch(app.el('member-profile-content').innerHTML,/mp-avatar-edit/);
});
test('choosing previews an emoji and Cancel restores the original without submitting anything',() => {
  const app=browser(); app.ctx.openAvatarPicker();
  app.ctx.selectMemberAvatar('🌪️');
  assert.equal(app.el('mp-avatar-current').textContent,'🌪️');
  app.ctx.closeAvatarPicker();
  assert.equal(app.el('mp-avatar-current').textContent,'🧑‍🚒');
  assert.equal(app.ctx.currentMemberProfile.avatar,'🧑‍🚒');
  assert.equal(app.requests.length,0);
  assert.equal(app.el('mp-avatar-picker').hidden,true);
});
test('Save persists the selection before updating the profile and menu, and sends no username or other fields',async () => {
  const app=browser(); app.ctx.openAvatarPicker(); app.ctx.selectMemberAvatar('🧯');
  await app.ctx.saveMemberAvatar({ preventDefault(){} });
  assert.equal(app.requests[0].url,'/api/profile'); assert.equal(app.requests[0].options.method,'PATCH');
  assert.deepEqual(JSON.parse(app.requests[0].options.body),{ avatar:'🧯' });
  assert.equal(app.ctx.currentMemberProfile.avatar,'🧯');
  assert.equal(app.ctx.currentUserProfile.Avatar,'🧯');
  assert.equal(app.menus.at(-1).avatar,'🧯');
  assert.equal(app.el('mp-avatar-picker').hidden,true);
  assert.equal(app.el('mp-avatar-status').textContent,'Profile emoji updated.');
});
test('a failed save keeps the original stored emoji and leaves the picker ready to retry',async () => {
  const app=browser(); app.ctx.openAvatarPicker(); app.ctx.selectMemberAvatar('🌩️');
  app.ctx.fetch=async () => ({ ok:false,status:500,json:async () => ({ error:{ message:'Please try again.' } }) });
  await app.ctx.saveMemberAvatar();
  assert.equal(app.ctx.currentMemberProfile.avatar,'🧑‍🚒');
  assert.equal(app.el('mp-avatar-picker').hidden,false);
  assert.match(app.el('mp-avatar-message').textContent,/try again/);
  assert.equal(app.el('mp-avatar-save').disabled,false);
});
test('double saves send one request and a late response cannot update a different signed in account',async () => {
  const app=browser(); app.ctx.openAvatarPicker(); app.ctx.selectMemberAvatar('🛰️');
  let finish,count=0;
  app.ctx.fetch=() => { count++; return new Promise(resolve => { finish=resolve; }); };
  const pending=app.ctx.saveMemberAvatar(); await app.ctx.saveMemberAvatar();
  assert.equal(count,1);
  app.ctx.currentUserProfile={ Username:'Other' }; app.ctx.clearMemberProfileState();
  finish({ ok:true,status:200,json:async () => ({ avatar:'🛰️' }) }); await pending;
  assert.equal(app.ctx.currentMemberProfile,null);
  assert.equal(app.ctx.currentUserProfile.Avatar,undefined);
});
test('saving while closing a profile can update your menu without changing the next profile you open',async () => {
  const app=browser(); app.ctx.openAvatarPicker(); app.ctx.selectMemberAvatar('🔦');
  let finish; app.ctx.fetch=() => new Promise(resolve => { finish=resolve; });
  const pending=app.ctx.saveMemberAvatar(); app.ctx.closeMemberProfile();
  app.ctx.renderMemberProfile({ ...app.profile,profileId:'other',avatar:'📢' });
  const html=app.el('member-profile-content').innerHTML;
  finish({ ok:true,status:200,json:async () => ({ avatar:'🔦' }) }); await pending;
  assert.equal(app.ctx.currentMemberProfile.avatar,'🔦');
  assert.equal(app.el('member-profile-content').innerHTML,html);
});
test('Escape closes the emoji picker before closing the whole profile',() => {
  const app=browser(); app.el('member-profile-panel').classList.add('open'); app.ctx.openAvatarPicker();
  app.events.keydown[0]({ key:'Escape',preventDefault(){} });
  assert.equal(app.el('mp-avatar-picker').hidden,true);
  assert.equal(app.el('member-profile-panel').classList.contains('open'),true);
  app.events.keydown[0]({ key:'Escape',preventDefault(){} });
  assert.equal(app.el('member-profile-panel').classList.contains('open'),false);
});
test('an older profile hydration response cannot overwrite an emoji saved in the meantime',async () => {
  const app=browser();
  let resolveHydration;
  app.ctx.fetch=(url,options) => options.method === 'GET' ? new Promise(resolve => { resolveHydration=resolve; }) :
    Promise.resolve({ ok:true,status:200,json:async () => ({ avatar:'📍' }) });
  const hydration=app.ctx.hydrateOwnMemberProfile();
  app.ctx.openAvatarPicker(); app.ctx.selectMemberAvatar('📍'); await app.ctx.saveMemberAvatar();
  resolveHydration({ ok:true,status:200,json:async () => ({ profile:{ ...app.profile,avatar:'🧑‍🚒' } }) });
  await hydration;
  assert.equal(app.ctx.currentMemberProfile.avatar,'📍');
  assert.equal(app.menus.at(-1).avatar,'📍');
});
