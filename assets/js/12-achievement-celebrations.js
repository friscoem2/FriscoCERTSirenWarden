/* One celebration at a time; the spreadsheet remains the source of every award. */
(() => {
  const queue = [];
  const seen = new Set();
  let active = null;
  let generation = 0;
  let frame = 0;
  let timers = [];
  let previousFocus = null;
  let savedInert = [];
  const get = id => document.getElementById(id);
  const escape = value => String(value ?? '').replace(/[&<>"']/g,c => ({ '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;' }[c]));
  const owner = () => String(window.currentUserProfile?.Username || '').trim().toLowerCase();
  const reducedMotion = () => Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
  const allowed = () => Boolean(owner()) && !get('kill-screen').classList.contains('visible');
  const schedule = (fn,delay) => { const id = setTimeout(fn,delay); timers.push(id); return id; };
  const clearAnimation = () => { frame++; timers.forEach(clearTimeout); timers = []; };

  function updateProfile(profile){
    if(profile && typeof updateOwnMemberProfileSnapshot === 'function') updateOwnMemberProfileSnapshot(profile);
  }
  function openPanel(){
    previousFocus = document.activeElement;
    const roots = ['app','native-form-modal','app-menu-backdrop','tour-backdrop','member-profile-panel','leaderboard-panel','weather-panel','test-admin-backdrop','app-shortcut-backdrop'];
    savedInert = roots.map(id => { const node = get(id); if(!node) return null; const previous = node.inert; node.inert = true; return [node,previous]; }).filter(Boolean);
    get('achievement-backdrop').hidden = false;
    get('achievement-backdrop').setAttribute('aria-hidden','false');
    get('achievement-close').focus();
  }
  function hidePanel(){
    clearAnimation();
    get('achievement-backdrop').hidden = true;
    get('achievement-backdrop').setAttribute('aria-hidden','true');
    savedInert.forEach(([node,value]) => { node.inert = value; });
    savedInert = [];
    get('app').inert = !allowed();
    if(previousFocus?.isConnected && previousFocus.getClientRects().length && !previousFocus.closest?.('[inert]')) previousFocus.focus();
    else if(allowed()) get('app-menu-button')?.focus();
    previousFocus = null;
  }
  function confetti(celebrate){
    const host = get('achievement-confetti');
    host.innerHTML = !celebrate || reducedMotion() ? '' : Array.from({ length:28 },(_,i) =>
      '<i style="--x:'+((i*37)%101)+'%;--delay:'+((i%7)*.07)+'s;--turn:'+((i*53)%360)+'deg;--color:'+['#efbd4d','#6ee7b7','#93c5fd','#f9a8d4'][i%4]+'"></i>').join('');
  }
  function waiting(){
    get('achievement-card').className = 'achievement-card is-checking';
    get('achievement-kicker').textContent = 'Your effort counts';
    get('achievement-title').textContent = active.transition.action === 'login' ? 'Welcome to your next chapter' : 'Making Frisco safer';
    get('achievement-copy').textContent = 'Your '+(active.transition.action === 'signup' ? 'signup' : active.transition.action === 'report' ? 'report' : 'login')+' is saved. Checking your achievements...';
    get('achievement-emblem').textContent = '\u2728';
    get('achievement-tier').textContent = 'A little effort. A safer community.';
    get('achievement-count').textContent = '';
    get('achievement-goal').textContent = '';
    get('achievement-step').textContent = 'Checking your progress';
    get('achievement-dots').innerHTML = '';
    get('achievement-next').disabled = true;
    get('achievement-next').textContent = 'Checking progress...';
    get('achievement-ring').style.strokeDashoffset = '100';
    confetti(false);
  }
  async function settle(transition,epoch){
    let candidate = transition.after;
    let last = CertAchievements.ready(candidate,transition.expected) ? CertAchievements.fingerprint(candidate) : null;
    const waits = [300,450,700,1000,1500,2000,2500,3000];
    for(const wait of waits){
      await new Promise(resolve => setTimeout(resolve,wait));
      if(epoch !== generation || !active || active.owner !== owner() || !allowed()) return null;
      try {
        const data = await fetchMemberProfileJson('/api/profile?fresh=1');
        if(epoch !== generation || !active || active.owner !== owner()) return null;
        candidate = data.profile;
        if(candidate?.profileId !== transition.before?.profileId) return null;
        const fingerprint = CertAchievements.fingerprint(candidate);
        if(CertAchievements.ready(candidate,transition.expected) && last === fingerprint) return candidate;
        last = CertAchievements.ready(candidate,transition.expected) ? fingerprint : null;
      } catch {
        if(!allowed()) return null;
        last = null;
      }
    }
    return null;
  }
  function pump(){
    runNext().catch(() => { if(active) finish(); });
  }
  async function runNext(){
    if(active || !queue.length || !allowed()) return;
    active = queue.shift();
    if(active.owner !== owner()){ finish(); return; }
    const epoch = generation;
    openPanel();
    waiting();
    const transition = active.transition;
    if(!transition.before){ pendingMessage(); return; }
    const after = await settle(transition,epoch);
    if(epoch !== generation || !active) return;
    if(!after){ if(allowed()) pendingMessage(); else cancelProfileCelebrations(); return; }
    updateProfile(after);
    active.events = CertAchievements.eventsFor({ ...transition,after });
    active.index = 0;
    if(!active.events.length){ finish(); return; }
    if(typeof closeNativeForm === 'function') closeNativeForm({ force:true,refresh:false });
    render();
  }
  function pendingMessage(){
    clearAnimation();
    get('achievement-card').className = 'achievement-card is-pending';
    get('achievement-kicker').textContent = 'You are all set';
    get('achievement-title').textContent = 'Your effort is recorded';
    get('achievement-copy').textContent = 'Your action is saved. Profile stats are still updating. Check your profile shortly for the latest progress.';
    get('achievement-step').textContent = 'Saved successfully';
    get('achievement-next').disabled = false;
    get('achievement-next').textContent = 'Continue';
    get('achievement-ring').style.strokeDashoffset = '100';
    active.events = []; active.index = 0;
  }
  function displayStage(stage){
    const ring = get('achievement-ring');
    ring.style.transition = 'none';
    ring.style.strokeDashoffset = String(100-stage.from);
    get('achievement-count').textContent = stage.target == null ? String(stage.toValue)+(active.events[active.index].type.startsWith('rank') ? ' signups' : '') : stage.fromValue+' / '+stage.target;
    get('achievement-goal').textContent = stage.label;
    ring.parentElement.setAttribute('aria-valuenow',String(Math.round(stage.to)));
    ring.parentElement.setAttribute('aria-valuetext',stage.target == null ? stage.label : stage.toValue+' of '+stage.target+'. '+stage.label);
    // Flush the initial value so the next frame visibly fills the circle.
    void ring.getBoundingClientRect();
    ring.style.transition = reducedMotion() ? 'none' : 'stroke-dashoffset 850ms cubic-bezier(.22,.7,.2,1)';
    ring.style.strokeDashoffset = String(100-stage.to);
    const event = active.events[active.index];
    get('achievement-count').textContent = event.type === 'badge-earned' ? 'Achievement unlocked' : stage.target == null ? stage.toValue+(event.type.startsWith('rank') ? ' signups' : ' complete') : stage.toValue+' / '+stage.target;
  }
  function render(){
    clearAnimation();
    const event = active.events[active.index],rank = event.type.startsWith('rank');
    const earned = ['badge-earned','badge-tier','rank-up'].includes(event.type);
    get('achievement-card').className = 'achievement-card '+(earned ? 'is-earned ' : '')+(rank ? 'is-rank' : event.after.tier || '');
    get('achievement-kicker').textContent = { 'badge-earned':'Achievement unlocked','badge-tier':'New badge tier','badge-progress':'Badge progress','rank-up':'Rank unlocked','rank-progress':'Your rank progress' }[event.type];
    get('achievement-title').textContent = rank ? (event.type === 'rank-up' ? 'Hello, '+event.after.rankName+'!' : 'Every watch counts') : event.badge.name;
    get('achievement-emblem').textContent = rank ? event.after.rankEmoji || '\u{1f31f}' : event.badge.emoji || '\u{1f3c5}';
    get('achievement-tier').textContent = rank ? event.after.rankName : event.type === 'badge-earned' ? 'Yours to keep' : event.after.tier === 'locked' ? 'Building toward Bronze' : CertAchievements.title(event.after.tier)+' badge';
    get('achievement-copy').textContent = rank
      ? event.type === 'rank-up' ? 'Your commitment earned you a new rank. Keep showing up for your community.'
        : Number(event.after.totalSignups) > Number(event.before.totalSignups) ? 'Another signup, another step forward. Your community is stronger with you in it.'
        : 'Here is where you stand. Keep showing up for your community and working toward your next rank.'
      : event.type === 'badge-earned' ? event.badge.name === 'CERT-ified Awesome' ? 'You are officially part of the watch. Welcome to the Frisco CERT siren team!' : (event.badge.criteria || 'You made it happen. This achievement is yours.')
      : event.type === 'badge-tier' ? 'You reached '+CertAchievements.title(event.after.tier)+'! '+(event.badge.criteria || 'Your dedication is paying off.')
      : (event.badge.criteria || 'Keep it going. You are getting closer to the next tier.');
    get('achievement-step').textContent = 'Moment '+(active.index+1)+' of '+active.events.length+(rank ? ' \u00b7 Rank progress' : '');
    get('achievement-dots').innerHTML = active.events.map((_,i) => '<span class="'+(i<=active.index ? 'complete' : '')+'" aria-hidden="true"></span>').join('');
    get('achievement-next').disabled = false;
    get('achievement-next').textContent = active.index === active.events.length-1 ? 'Back to map' : 'Next';
    confetti(earned);
    const stages = reducedMotion() ? event.stages.slice(-1) : event.stages;
    const version = frame;
    stages.forEach((stage,index) => {
      if(index === 0) displayStage(stage);
      else schedule(() => { if(version === frame && active) displayStage(stage); },index*1200);
    });
    get('achievement-title').focus({ preventScroll:true });
  }
  function next(){
    if(!active || get('achievement-next').disabled) return;
    if(!active.events?.length || active.index === active.events.length-1){ finish(); return; }
    active.index++; render();
  }
  function finish(){
    if(!active) return;
    generation++;
    const completed = active;
    active = null;
    hidePanel();
    completed.resolve();
    pump();
  }
  function cancelProfileCelebrations(){
    generation++;
    if(active){ const canceled = active; active = null; hidePanel(); canceled.resolve(); }
    for(const item of queue.splice(0)) item.resolve();
    seen.clear();
  }
  function queueProfileCelebrations(transition){
    if(!transition?.id || !owner() || String(transition.username || '').trim().toLowerCase() !== owner() || owner() === 'admin' || seen.has(transition.id)) return Promise.resolve();
    seen.add(transition.id);
    if(seen.size > 100) seen.delete(seen.values().next().value);
    return new Promise(resolve => { queue.push({ transition,owner:owner(),resolve }); pump(); });
  }
  document.addEventListener('keydown',event => {
    if(get('achievement-backdrop').hidden) return;
    if(event.key === 'Escape'){ event.preventDefault(); event.stopImmediatePropagation(); finish(); }
    if(event.key === 'Tab'){
      const controls = [get('achievement-close'),get('achievement-next')].filter(node => !node.disabled);
      const first = controls[0],last = controls[controls.length-1];
      if(event.shiftKey && (document.activeElement === first || document.activeElement === get('achievement-title'))){ event.preventDefault(); last.focus(); }
      else if(!event.shiftKey && document.activeElement === last){ event.preventDefault(); first.focus(); }
    }
  },true);
  window.queueProfileCelebrations = queueProfileCelebrations;
  window.nextProfileCelebration = next;
  window.skipProfileCelebrations = finish;
  window.cancelProfileCelebrations = cancelProfileCelebrations;
  window.addEventListener('cert:user-ready',pump);
})();
