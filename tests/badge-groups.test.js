const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const root = path.resolve(__dirname,'..');
const read = file => fs.readFileSync(path.join(root,file),'utf8');
const ctx = { module:{ exports:{} },process:{ env:{ SESSION_SECRET:'fictional-badge-group-test-secret-at-least-32' } },
  require:name => name === './google-sheets' ? {} : require(name) };
vm.runInNewContext(read('lib/member-profile-store.js'),ctx);
const store = ctx.module.exports;
const names = {
  milestone:['First Responder','On Fire','Explorer','Neighborhood Watch','All Clear'],
  achievement:['CERT-ified Awesome','First Watch','O.G.','Loud and Clear','Answering the Call'],
};
const rule = (name,Type,tiered) => ({ 'Badge Name':name,Emoji:'V',Type,Criteria:'An example criterion',
  Bronze:tiered ? '3':'N/A',Silver:tiered ? '7':'N/A',Gold:tiered ? '15':'N/A',Diamond:tiered ? '30':'N/A' });
test('the new Type column groups the five named milestones and five achievements, including the live spelling',() => {
  for(const name of names.milestone){
    const badge=store.buildBadge(rule(name,'Milestone',true),{ [name]:'4' });
    assert.equal(badge.category,'milestone'); assert.equal(badge.type,'tiered');
    assert.equal(badge.tier,'bronze'); assert.equal(badge.value,4);
  }
  for(const name of names.achievement){
    const badge=store.buildBadge(rule(name,'Acheivement',false),{ [name]:'TRUE' });
    assert.equal(badge.category,'achievement'); assert.equal(badge.type,'milestone');
    assert.equal(badge.unlocked,true);
  }
});
test('grouping follows sheet Type rather than badge names and does not change how thresholds work',() => {
  const tiered=store.buildBadge(rule('A new badge',' Achievement ',true),{ 'A new badge':'5' });
  assert.equal(tiered.category,'achievement'); assert.equal(tiered.type,'tiered'); assert.equal(tiered.nextThreshold,7);
  const once=store.buildBadge(rule('An unusual milestone','Milestone Badges',false),{ 'An unusual milestone':'TRUE' });
  assert.equal(once.category,'milestone'); assert.equal(once.type,'milestone'); assert.equal(once.unlocked,true);
  for(const Type of ['Achievement','Achievements','Acheivement','Acheivements']) assert.equal(store.buildBadge(rule('Test',Type,false),{}).category,'achievement');
});
test('older rule caches without Type still display both kinds of badge',() => {
  assert.equal(store.buildBadge(rule('Legacy',undefined,true),{}).category,'milestone');
  assert.equal(store.buildBadge(rule('Legacy',undefined,false),{}).category,'achievement');
});
function profileUi(){
  const nodes=new Map();
  function el(id){
    if(!nodes.has(id)) nodes.set(id,{ innerHTML:'',textContent:'',hidden:false,style:{ setProperty(){} },
      scrollIntoView(){},classList:{ remove(){},add(){} },setAttribute(){},querySelectorAll:() => [] });
    return nodes.get(id);
  }
  const ui=vm.createContext({ document:{ getElementById:el,querySelectorAll:() => [],addEventListener(){} },
    currentUserProfile:null,innerHeight:800,addEventListener(){},requestAnimationFrame:fn => fn(),
    esc:value => String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;') });
  ui.window=ui;
  vm.runInContext(read('assets/js/09-member-profile.js'),ui);
  return { ui,el };
}
test('profile groups remain visibly separated while detail buttons use their original badge indexes',() => {
  const app=profileUi();
  const badges=[
    store.buildBadge(rule('First Watch','Acheivement',false),{ 'First Watch':true }),
    store.buildBadge(rule('Explorer','Milestone',true),{ Explorer:5 }),
    store.buildBadge(rule('Loud and Clear','Achievement',false),{}),
    store.buildBadge(rule('All Clear','Milestone',true),{ 'All Clear':7 }),
  ];
  app.ui.renderMemberProfile({ publicName:'Test',badges });
  const html=app.el('member-profile-content').innerHTML;
  const milestone=html.slice(html.indexOf('aria-labelledby="mp-badges-milestone"'),html.indexOf('aria-labelledby="mp-badges-achievement"'));
  const achievements=html.slice(html.indexOf('aria-labelledby="mp-badges-achievement"'));
  assert.match(milestone,/>Milestone Badges</); assert.match(achievements,/>Achievements</);
  assert.match(milestone,/showProfileBadgeDetail\(1\)/); assert.match(milestone,/showProfileBadgeDetail\(3\)/);
  assert.doesNotMatch(milestone,/showProfileBadgeDetail\(0\)/);
  assert.match(achievements,/showProfileBadgeDetail\(0\)/); assert.match(achievements,/showProfileBadgeDetail\(2\)/);
  app.ui.showProfileBadgeDetail(2);
  assert.match(app.el('mp-badge-detail').innerHTML,/Loud and Clear/);
  assert.match(app.el('mp-badge-detail').innerHTML,/Locked achievement/);
});
test('empty groups and older browser snapshots are readable, and the requested header is used',() => {
  const app=profileUi();
  const empty=app.ui.renderProfileBadgeGroups([]);
  assert.match(empty,/No milestone badges configured/); assert.match(empty,/No achievements configured/);
  const legacy=app.ui.renderProfileBadgeGroups([{ name:'Old tier',type:'tiered',thresholds:{} },{ name:'Old award',type:'milestone' }]);
  assert.match(legacy,/Old tier/); assert.match(legacy,/Old award/);
  const html=read('index.html');
  assert.match(html,/<h1>Outdoor Warning Siren Warden<\/h1>/);
  assert.doesNotMatch(html,/Frisco Outdoor Warning Siren Map/);
});
