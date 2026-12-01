const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { detectInstallContext } = require('../assets/js/install-context');
const achievements = require('../assets/js/achievement-progress');
const fixtures = require('./fixtures/install-user-agents.json');
const root = path.resolve(__dirname,'..');
const read = name => fs.readFileSync(path.join(root,name),'utf8');

for(const fixture of fixtures) test('install detection: '+fixture.name,() => {
  const ctx = detectInstallContext({ userAgent:fixture.userAgent,maxTouchPoints:fixture.maxTouchPoints,standalone:false },{ matchMedia:() => ({ matches:false }) });
  for(const [key,value] of Object.entries(fixture.expected)) assert.equal(ctx[key],value);
  assert.equal(ctx.standalone,false);
});
test('both Apple and display-mode standalone signals hide an already running app',() => {
  const ua=fixtures.find(f => f.name === 'Chrome Android').userAgent;
  assert.equal(detectInstallContext({ userAgent:ua,standalone:true },{}).standalone,true);
  assert.equal(detectInstallContext({ userAgent:ua },{ matchMedia:() => ({ matches:true }) }).standalone,true);
});
function client(name = 'Chrome Android',{ loggedIn = true,standalone = false,clipboardFails = false } = {}) {
  const fixture = fixtures.find(f => f.name === name);
  assert.ok(fixture,name);
  const nodes = new Map(),events = {},documentEvents = {};
  let copied = '';
  const document={ activeElement:null,addEventListener:(type,fn) => { documentEvents[type]=fn; } };
  const node = id => {
    if(!nodes.has(id)){
      const classes=new Set();
      const value={ hidden:id === 'app-shortcut-backdrop',inert:false,isConnected:true,disabled:false,value:'',innerHTML:'',textContent:'',
        classList:{ contains:c=>classes.has(c),add:c=>classes.add(c) },
        setAttribute(){},getClientRects:()=>[1],focus(){ document.activeElement=this; },select(){ this.selected=true; },closest:()=>null,
        querySelectorAll:()=>[node('app-shortcut-close'),node('app-shortcut-done')],
      };
      nodes.set(id,value);
    }
    return nodes.get(id);
  };
  document.getElementById=node;
  const navigator={ userAgent:fixture.userAgent,maxTouchPoints:fixture.maxTouchPoints,standalone,
    clipboard:{ async writeText(value){ if(clipboardFails)throw new Error('Denied');copied=value; } } };
  const media={ matches:standalone,addEventListener:(type,fn)=>{ events['display-change']=fn; } };
  const ctx=vm.createContext({
    document,navigator,location:{ origin:'https://cert.example.test' },CertInstall:{ detectInstallContext },
    currentUserProfile:loggedIn ? { Username:'VolunteerA' }:null,
    matchMedia:()=>media,addEventListener:(type,fn)=>{ events[type]=fn; },closeAppMenu(){},
  });
  ctx.window=ctx;
  vm.runInContext(read('assets/js/13-app-shortcut.js'),ctx);
  return { ctx,node,events,documentEvents,media,navigator,get copied(){ return copied; } };
}
test('the menu guide is mobile only, requires sign in, never opens automatically, and hides in standalone',() => {
  for(const [name,options,hidden] of [
    ['Chrome Android',{},false],['Safari iOS 26 (frozen OS token)',{},false],
    ['Chrome Android',{ loggedIn:false },true],['Desktop Chrome',{},true],['Chrome Android',{ standalone:true },true],
  ]){
    const app=client(name,options);app.events.DOMContentLoaded();
    assert.equal(app.node('app-shortcut-button').hidden,hidden);
    assert.equal(app.node('app-shortcut-backdrop').hidden,true);
    app.ctx.openAppShortcut();
    assert.equal(app.node('app-shortcut-backdrop').hidden,hidden);
  }
});
test('Safari 26 gets the new menu and web app switch while older Safari uses Share',() => {
  const modern=client('Safari iOS 26 (frozen OS token)');modern.ctx.openAppShortcut();
  assert.match(modern.node('app-shortcut-instructions').innerHTML,/•••/);
  assert.match(modern.node('app-shortcut-instructions').innerHTML,/Open as Web App/);
  const older=client('Safari iOS 18');older.ctx.openAppShortcut();
  assert.match(older.node('app-shortcut-instructions').innerHTML,/square with an up arrow/);
  assert.doesNotMatch(older.node('app-shortcut-instructions').innerHTML,/Open as Web App/);
});
test('Opera on iPhone recommends Safari and in-app Android recommends opening an actual browser',() => {
  const opera=client('Opera GX iOS');opera.ctx.openAppShortcut();
  assert.match(opera.node('app-shortcut-instructions').innerHTML,/Copy the link/);
  assert.match(opera.node('app-shortcut-instructions').innerHTML,/Safari/);
  assert.doesNotMatch(opera.node('app-shortcut-instructions').innerHTML,/bookmark/);
  const builtIn=client('Android WebView');builtIn.ctx.openAppShortcut();
  assert.match(builtIn.node('app-shortcut-instructions').innerHTML,/Open in Chrome/);
});
test('an Android prompt can be captured before sign in and used once from a user tap',async () => {
  const app=client('Firefox Android',{ loggedIn:false });
  let prompts=0,prevented=0;
  app.events.beforeinstallprompt({ preventDefault(){ prevented++; },prompt:async()=>{ prompts++; },userChoice:Promise.resolve({ outcome:'dismissed' }) });
  assert.equal(prevented,1);assert.equal(prompts,0);
  app.ctx.currentUserProfile={ Username:'VolunteerA' };
  app.events['cert:user-ready']();app.ctx.openAppShortcut();
  assert.match(app.node('app-shortcut-instructions').innerHTML,/Install app/);
  assert.match(app.node('app-shortcut-instructions').innerHTML,/<details>/);
  await app.ctx.triggerShortcutInstall();await app.ctx.triggerShortcutInstall();
  assert.equal(prompts,1);
  assert.match(app.node('app-shortcut-status').textContent,/No problem/);
  assert.doesNotMatch(app.node('app-shortcut-instructions').innerHTML,/<details>/);
});
test('without an install event the browser specific manual steps are shown directly',() => {
  const app=client('Samsung Internet');app.ctx.openAppShortcut();
  assert.match(app.node('app-shortcut-instructions').innerHTML,/Add page to/);
  assert.doesNotMatch(app.node('app-shortcut-instructions').innerHTML,/app-shortcut-install/);
});
test('appinstalled and display mode changes hide all shortcut UI immediately',() => {
  for(const event of ['appinstalled','display-change']){
    const app=client();app.ctx.openAppShortcut();
    if(event === 'display-change') app.media.matches=true;
    app.events[event]();
    assert.equal(app.node('app-shortcut-button').hidden,true);
    assert.equal(app.node('app-shortcut-backdrop').hidden,true);
  }
});
test('failed native installation falls back to manual instructions',async () => {
  const app=client();
  app.events.beforeinstallprompt({ preventDefault(){},prompt:async()=>{ throw new Error('Unavailable'); } });
  app.ctx.openAppShortcut();await app.ctx.triggerShortcutInstall();
  assert.match(app.node('app-shortcut-status').textContent,/manual steps/);
  assert.match(app.node('app-shortcut-instructions').innerHTML,/Add to Home screen/);
});
test('copy link uses the origin and provides a selected text field when clipboard access is denied',async () => {
  for(const clipboardFails of [false,true]){
    const app=client('Opera iOS',{ clipboardFails });app.ctx.openAppShortcut();
    await app.ctx.copyShortcutLink();
    if(clipboardFails){
      assert.equal(app.node('app-shortcut-link').value,'https://cert.example.test');
      assert.equal(app.node('app-shortcut-link').hidden,false);
      assert.equal(app.node('app-shortcut-link').selected,true);
    } else {
      assert.equal(app.copied,'https://cert.example.test');
      assert.equal(app.node('app-shortcut-status').textContent,'Copied!');
    }
  }
});
test('keyboard focus is contained and logout closes shortcut instructions',() => {
  const app=client();app.ctx.openAppShortcut();
  app.ctx.openAppShortcut();
  let prevented=false;
  app.node('app-shortcut-done').focus();
  app.documentEvents.keydown({ key:'Tab',shiftKey:false,preventDefault(){ prevented=true; } });
  assert.equal(prevented,true);assert.equal(app.ctx.document.activeElement,app.node('app-shortcut-close'));
  app.ctx.currentUserProfile=null;app.ctx.refreshAppShortcutMenu();
  assert.equal(app.node('app-shortcut-backdrop').hidden,true);assert.equal(app.node('app').inert,true);
  app.ctx.currentUserProfile={ Username:'VolunteerA' };app.node('app').inert=false;
  app.ctx.openAppShortcut();app.ctx.closeAppShortcut();
  assert.equal(app.node('app').inert,false);assert.equal(app.ctx.document.activeElement,app.node('app-menu-button'));
});
test('rank cards are generated only for signups, including when other actions show changed rank data',() => {
  const before={ profileId:'same',totalSignups:1,rankName:'New',nextRank:'Observer',rankTarget:2,badges:[] };
  const after={ ...before,totalSignups:2,rankName:'Observer',nextRank:'Spotter',rankTarget:4 };
  for(const action of ['login','report']) assert.equal(achievements.eventsFor({ action,before,after }).some(e=>e.type.startsWith('rank')),false);
  assert.equal(achievements.eventsFor({ action:'signup',before,after }).at(-1).type,'rank-up');
});
test('manifest and markup bundle the requested logo and contain no old Drive logo reference',() => {
  const html=read('index.html'),manifest=JSON.parse(read('manifest.webmanifest'));
  assert.doesNotMatch(html,/16Lg4zmmXXKSeqZXpguuJMuZVAh3Xu9dv/);
  assert.match(html,/Create App Shortcut/);
  assert.equal(manifest.display,'standalone');assert.equal(manifest.start_url,'/');assert.equal(manifest.scope,'/');
  for(const icon of manifest.icons)assert.ok(fs.existsSync(path.join(root,icon.src.replace(/^\//,''))));
  assert.deepEqual(manifest.icons.map(i=>i.sizes),['192x192','512x512','512x512']);
  assert.equal(manifest.icons.at(-1).purpose,'maskable');
  assert.equal(fs.existsSync(path.join(root,'lib/admin-ip-guard.js')),false);
  assert.equal(fs.existsSync(path.join(root,'proxy.ts')),false);
  assert.equal(JSON.parse(read('vercel.json')).proxy,undefined);
});
