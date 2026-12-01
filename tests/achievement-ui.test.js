const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const achievements = require('../assets/js/achievement-progress');
const root = path.resolve(__dirname,'..');
const read = file => fs.readFileSync(path.join(root,file),'utf8');
const flush = async () => { for(let i=0;i<12;i++) await Promise.resolve(); };
const badge = (name,unlocked = false) => ({ name,type:'milestone',emoji:'V',criteria:'Test achievement',unlocked,value:unlocked ? 1:0,tier:unlocked ? 'earned':'locked' });
const before = { profileId:'test-member',firstLogin:'already',totalSignups:1,reportsSubmitted:0,rankTarget:2,rankName:'New',nextRank:'Observer',rankEmoji:'N',
  badges:[badge('First Watch'),badge('Signal Logged')] };
const after = { ...before,totalSignups:2,rankTarget:4,rankName:'Observer',nextRank:'Spotter',rankEmoji:'O',
  badges:[badge('First Watch',true),badge('Signal Logged',true)] };
function client({ reducedMotion = false, fetchProfile = async () => ({ profile:after }) } = {}) {
  let clock = 0,nextId = 0;
  const timers = new Map(),elements = new Map(),listeners = {},updated = [];
  const document = { activeElement:null,addEventListener(type,fn){ listeners[type]=fn; } };
  function element(id) {
    if(!elements.has(id)){
      const classes = new Set();
      elements.set(id,{ id,hidden:id === 'achievement-backdrop',disabled:false,inert:false,isConnected:true,attributes:{},innerHTML:'',textContent:'',
        style:{},className:'',parentElement:{ setAttribute() {} },
        classList:{ contains:c => classes.has(c),add:c => classes.add(c),remove:c => classes.delete(c) },
        setAttribute(key,value){ this.attributes[key]=value; },getClientRects:() => [1],getBoundingClientRect:() => ({}),
        focus(){ document.activeElement=this; },closest:() => null,
      });
    }
    return elements.get(id);
  }
  document.getElementById = element;
  const ctx = vm.createContext({ document,CertAchievements:achievements,Promise,
    setTimeout(fn,delay = 0){ const id=++nextId;timers.set(id,{ at:clock+delay,fn });return id; },
    clearTimeout:id => timers.delete(id),addEventListener() {},matchMedia:() => ({ matches:reducedMotion }),
    currentUserProfile:{ Username:'VolunteerA' },
    fetchMemberProfileJson:fetchProfile,updateOwnMemberProfileSnapshot:profile => updated.push(profile),
    closeNativeForm() {},
  });
  ctx.window=ctx;
  vm.runInContext(read('assets/js/12-achievement-celebrations.js'),ctx);
  async function tick(ms = 350) {
    const until=clock+ms;
    for(;;){
      await flush();
      const due=[...timers].filter(([,timer]) => timer.at <= until).sort((a,b) => a[1].at-b[1].at)[0];
      if(!due) break;
      const [id,timer]=due;timers.delete(id);clock=timer.at;timer.fn();
    }
    clock=until;await flush();
  }
  const transition = (id='one',changes={}) => ({ id,username:'VolunteerA',action:'signup',before,after,expected:{ totalSignups:2 },status:'complete',...changes });
  return { ctx,element,listeners,updated,tick,transition,timers };
}

test('celebrations show each badge with Next and put rank progress last', async () => {
  const app=client();
  const completion=app.ctx.queueProfileCelebrations(app.transition());
  assert.equal(app.element('achievement-backdrop').hidden,false);
  assert.equal(app.element('achievement-next').disabled,true);
  await app.tick();
  assert.equal(app.element('achievement-title').textContent,'First Watch');
  assert.equal(app.element('achievement-next').textContent,'Next');
  assert.match(app.element('achievement-step').textContent,/Moment 1 of 3/);
  app.ctx.nextProfileCelebration();
  assert.equal(app.element('achievement-title').textContent,'Signal Logged');
  app.ctx.nextProfileCelebration();
  assert.equal(app.element('achievement-title').textContent,'Hello, Observer!');
  assert.equal(app.element('achievement-next').textContent,'Back to map');
  await app.tick(1300);
  assert.equal(app.element('achievement-goal').textContent,'to Spotter');
  assert.equal(app.element('achievement-count').textContent,'2 / 4');
  app.ctx.nextProfileCelebration();
  await completion;
  assert.equal(app.element('achievement-backdrop').hidden,true);
  assert.equal(app.element('app').inert,false);
  assert.equal(app.updated.length,1);
});

test('snapshot retries wait for real stats and never invent an award from a stale response', async () => {
  let reads=0;
  const app=client({ fetchProfile:async () => ({ profile:++reads < 2 ? before:after }) });
  app.ctx.queueProfileCelebrations(app.transition('delayed',{ after:before,status:'pending' }));
  await app.tick(350);
  assert.equal(app.element('achievement-next').disabled,true);
  await app.tick(500);
  assert.equal(app.element('achievement-next').disabled,true);
  await app.tick(750);
  assert.equal(app.element('achievement-title').textContent,'First Watch');
  assert.equal(reads,3);
});

test('a stats timeout keeps the action saved and provides a way back without claiming an achievement', async () => {
  const app=client({ fetchProfile:async () => ({ profile:before }) });
  const completion=app.ctx.queueProfileCelebrations(app.transition('still-calculating',{ after:before,status:'pending' }));
  await app.tick(12000);
  assert.equal(app.element('achievement-title').textContent,'Your effort is recorded');
  assert.match(app.element('achievement-copy').textContent,/action is saved/);
  assert.equal(app.element('achievement-next').textContent,'Continue');
  app.ctx.nextProfileCelebration();await completion;
  assert.equal(app.element('achievement-backdrop').hidden,true);
});

test('multiple actions queue in order and duplicate transition IDs do not replay', async () => {
  const app=client();
  const first=app.ctx.queueProfileCelebrations(app.transition('first'));
  const duplicate=app.ctx.queueProfileCelebrations(app.transition('first'));
  const second=app.ctx.queueProfileCelebrations(app.transition('second',{ action:'report' }));
  await duplicate;await app.tick();
  app.ctx.skipProfileCelebrations();await first;await app.tick();
  assert.equal(app.element('achievement-title').textContent,'First Watch');
  app.ctx.skipProfileCelebrations();await second;
  assert.equal(app.element('achievement-backdrop').hidden,true);
  assert.equal(app.updated.length,2);
});

test('skipping a waiting card invalidates its in-flight response before the next action', async () => {
  let finishRead,reads=0;
  const app=client({ fetchProfile:() => ++reads === 1 ? new Promise(resolve => { finishRead=resolve; }) : Promise.resolve({ profile:after }) });
  const first=app.ctx.queueProfileCelebrations(app.transition('old'));
  await app.tick();
  app.ctx.skipProfileCelebrations();await first;
  app.ctx.queueProfileCelebrations(app.transition('new'));
  finishRead({ profile:{ ...after,rankName:'Wrong stale rank' } });
  await app.tick();
  assert.equal(app.element('achievement-title').textContent,'First Watch');
  assert.equal(app.updated.length,1);
  assert.equal(app.updated[0].rankName,'Observer');
});

test('logout cancels the queue and late responses cannot show the previous volunteer profile', async () => {
  let finishRead;
  const app=client({ fetchProfile:() => new Promise(resolve => { finishRead=resolve; }) });
  const completion=app.ctx.queueProfileCelebrations(app.transition());
  await app.tick();
  app.ctx.currentUserProfile=null;
  app.ctx.cancelProfileCelebrations();await completion;
  finishRead({ profile:after });await flush();
  assert.equal(app.element('achievement-backdrop').hidden,true);
  assert.equal(app.element('app').inert,true);
  assert.equal(app.updated.length,0);
});

test('other user snapshots and shared Admin login never enter the achievement queue', async () => {
  const app=client();
  await app.ctx.queueProfileCelebrations(app.transition('other',{ username:'AnotherVolunteer' }));
  app.ctx.currentUserProfile={ Username:'Admin' };
  await app.ctx.queueProfileCelebrations(app.transition('admin',{ username:'Admin' }));
  assert.equal(app.element('achievement-backdrop').hidden,true);
  assert.equal(app.timers.size,0);
});

test('reduced motion shows the final progress without confetti or motion delays', async () => {
  const app=client({ reducedMotion:true });
  app.ctx.queueProfileCelebrations(app.transition());
  await app.tick();
  assert.equal(app.element('achievement-confetti').innerHTML,'');
  assert.equal(app.element('achievement-ring').style.transition,'none');
  app.ctx.nextProfileCelebration();app.ctx.nextProfileCelebration();
  assert.equal(app.element('achievement-goal').textContent,'to Spotter');
  assert.equal(app.element('achievement-ring').style.strokeDashoffset,'50');
});

test('keyboard focus wraps within the celebration and Escape safely skips it', async () => {
  const app=client();
  app.ctx.queueProfileCelebrations(app.transition());await app.tick();
  const next=app.element('achievement-next');next.focus();
  let prevented=false;
  app.listeners.keydown({ key:'Tab',shiftKey:false,preventDefault(){ prevented=true; } });
  assert.equal(prevented,true);assert.equal(app.element('achievement-close'),app.ctx.document.activeElement);
  app.listeners.keydown({ key:'Escape',preventDefault(){},stopImmediatePropagation(){} });
  assert.equal(app.element('achievement-backdrop').hidden,true);
});

test('sheet names and criteria render as text, and each ring starts from the before snapshot', async () => {
  const tier={ name:'<img src=x onerror=alert(1)>',type:'tiered',emoji:'E',criteria:'<script>bad()</script>',
    value:1,tier:'locked',unlocked:false,thresholds:{ bronze:3,silver:7,gold:12,diamond:20 } };
  const b={ ...before,badges:[tier] },a={ ...before,badges:[{ ...tier,value:2 }] };
  const app=client({ fetchProfile:async () => ({ profile:a }) });
  app.ctx.queueProfileCelebrations(app.transition('text',{ before:b,after:a,expected:{} }));
  await app.tick();
  assert.equal(app.element('achievement-title').textContent,tier.name);
  assert.equal(app.element('achievement-copy').textContent,tier.criteria);
  assert.equal(app.element('achievement-count').textContent,'2 / 3');
  assert.ok(Number(app.element('achievement-ring').style.strokeDashoffset) < 67);
});
