/* Cancellation is publicly visible; changing it requires a verified admin session. */
let scheduledTestStatus = { canceled:null, available:false };
let cancellationAccessBlocked = true;
let cancellationRevision = 0;
let cancellationRead = null;
let cancellationWrite = false;
let adminCancellationDirty = false;
let adminCancellationReturnFocus = null;
let cancellationPollTimer = null;

function updateAdminCancellationAction(){
  const checkbox = document.getElementById('admin-test-canceled');
  const button = document.getElementById('admin-test-save');
  button.textContent = checkbox.checked ? 'Cancel Scheduled Test' : 'Restore Scheduled Test';
  button.disabled = cancellationWrite || !scheduledTestStatus.available || !window.currentUserIsAdmin || checkbox.checked === scheduledTestStatus.canceled;
}

function updateTestAdministrationUI(){
  const canceled = scheduledTestStatus.canceled === true;
  const available = scheduledTestStatus.available;
  const notice = document.getElementById('login-cancellation-notice');
  notice.hidden = available && !canceled;
  notice.textContent = canceled
    ? 'The scheduled siren test has been canceled. You can still sign in for details.'
    : 'The scheduled test status is temporarily unavailable. You can still sign in; please check the status again before heading out.';
  const admin = Boolean(window.currentUserProfile && window.currentUserIsAdmin);
  document.getElementById('admin-test-button').hidden = !admin;
  document.getElementById('admin-test-menu-label').textContent = canceled ? 'Restore Scheduled Test' : 'Cancel Scheduled Test';
  const banner = document.getElementById('admin-test-notice');
  banner.hidden = !admin || (available && !canceled);
  document.getElementById('admin-test-notice-text').textContent = canceled
    ? 'The scheduled test is canceled. Administrator access remains available.'
    : 'Testing status could not be confirmed. Administrator access remains available.';
  const checkbox = document.getElementById('admin-test-canceled');
  if(!adminCancellationDirty) checkbox.checked = canceled;
  checkbox.disabled = !admin || !available || cancellationWrite;
  document.getElementById('admin-test-current-status').textContent = !available ? 'Status unavailable' : canceled ? 'Scheduled test canceled' : 'Scheduled testing enabled';
  updateAdminCancellationAction();
}

function closeVolunteerOverlays(){
  if(typeof closeAppShortcut === 'function') closeAppShortcut(false);
  if(typeof cancelProfileCelebrations === 'function') cancelProfileCelebrations();
  if(typeof closeAppMenu === 'function') closeAppMenu(false);
  if(typeof closeTour === 'function') closeTour();
  if(typeof closeNativeForm === 'function') closeNativeForm({ force:true, refresh:false });
  if(typeof closeMemberProfile === 'function') closeMemberProfile();
  if(typeof stopLocationTracking === 'function') stopLocationTracking();
  if(typeof closeLeaderboard === 'function') closeLeaderboard();
  if(typeof closeWeatherPanel === 'function') closeWeatherPanel();
  if(typeof closeLightbox === 'function') closeLightbox();
}

function applyScheduledTestAccess(force = false){
  updateTestAdministrationUI();
  const screen = document.getElementById('kill-screen');
  if(!window.currentUserProfile){
    document.getElementById('app').inert = true;
    screen.classList.remove('visible');
    cancellationAccessBlocked = true;
    return;
  }
  if(window.orientationRequired){
    document.getElementById('app').inert = true;
    screen.classList.remove('visible');
    if(typeof openTour === 'function') openTour({ required:true,step:window.orientationStep || 0 });
    return;
  }
  const blocked = !window.currentUserIsAdmin && (!scheduledTestStatus.available || scheduledTestStatus.canceled);
  document.getElementById('app').inert = Boolean(blocked);
  screen.classList.toggle('visible', blocked);
  if(blocked){
    document.getElementById('cancellation-screen-title').textContent = scheduledTestStatus.canceled ? 'Testing Canceled' : 'Test status unavailable';
    document.getElementById('cancellation-screen-message').textContent = scheduledTestStatus.canceled
      ? 'The scheduled siren test has been canceled. Please stay home and check back for the next scheduled test.'
      : 'We could not confirm the test status. Please try again shortly or contact the CERT team.';
    if(!cancellationAccessBlocked || force){ closeVolunteerOverlays(); screen.focus({ preventScroll:true }); }
  } else if(cancellationAccessBlocked || force){
    if(typeof loadAuthenticatedApp === 'function') loadAuthenticatedApp(true);
    window.dispatchEvent(new CustomEvent('cert:user-ready', { detail:window.currentUserProfile }));
  }
  cancellationAccessBlocked = blocked;
}

function setTestCancellationState(status, force = false){
  scheduledTestStatus = status?.available === true && typeof status.canceled === 'boolean'
    ? { canceled:status.canceled, available:true } : { canceled:null, available:false };
  applyScheduledTestAccess(force);
}

function applySessionCancellation(status){
  cancellationRevision++;
  if(status) setTestCancellationState(status, true);
  else applyScheduledTestAccess(true);
}

function refreshTestCancellationStatus(){
  if(cancellationRead) return cancellationRead;
  const revision = cancellationRevision;
  cancellationRead = (async () => {
    try {
      const response = await fetch('/api/kill-switch', { method:'GET', credentials:'same-origin', cache:'no-store', headers:{ Accept:'application/json' } });
      const data = await response.json();
      if(revision === cancellationRevision && !cancellationWrite) setTestCancellationState(response.ok ? data : null);
    } catch {
      if(revision === cancellationRevision && !cancellationWrite) setTestCancellationState(null);
    } finally { cancellationRead = null; }
  })();
  return cancellationRead;
}

function initializeTestCancellation(){
  if(!cancellationPollTimer) cancellationPollTimer = setInterval(() => {
    if(!document.hidden && !cancellationWrite) refreshTestCancellationStatus();
  }, 30000);
  return refreshTestCancellationStatus();
}

async function openTestAdministration(){
  if(!window.currentUserIsAdmin) return;
  adminCancellationReturnFocus = document.activeElement;
  if(typeof closeAppMenu === 'function') closeAppMenu(false);
  adminCancellationDirty = false;
  document.getElementById('admin-test-result').textContent = '';
  const panel = document.getElementById('test-admin-backdrop');
  panel.hidden = false;
  panel.setAttribute('aria-hidden','false');
  updateTestAdministrationUI();
  document.getElementById('admin-test-close').focus();
  await refreshTestCancellationStatus();
}

function closeTestAdministration(){
  if(cancellationWrite) return;
  const panel = document.getElementById('test-admin-backdrop');
  panel.hidden = true;
  panel.setAttribute('aria-hidden','true');
  adminCancellationDirty = false;
  const target = adminCancellationReturnFocus;
  adminCancellationReturnFocus = null;
  if(target?.isConnected && target.getClientRects().length) target.focus();
  else document.getElementById('app-menu-button')?.focus();
}

function changeCancellationDraft(){ adminCancellationDirty = true; updateAdminCancellationAction(); }

async function saveTestCancellation(event){
  event.preventDefault();
  if(cancellationWrite || !window.currentUserIsAdmin || !scheduledTestStatus.available) return;
  const canceled = document.getElementById('admin-test-canceled').checked;
  if(canceled === scheduledTestStatus.canceled) return;
  cancellationWrite = true;
  cancellationRevision++;
  updateTestAdministrationUI();
  const result = document.getElementById('admin-test-result');
  result.textContent = 'Saving the scheduled test setting...';
  try {
    const response = await fetch('/api/kill-switch', {
      method:'POST', credentials:'same-origin', cache:'no-store',
      headers:{ 'Content-Type':'application/json', Accept:'application/json' }, body:JSON.stringify({ canceled }),
    });
    let data = {};
    try { data = await response.json(); } catch {}
    if(response.status === 401){
      if(typeof expireLocalSession === 'function') expireLocalSession();
      throw new Error('Your session expired. Please sign in again.');
    }
    if(!response.ok || data.available !== true || data.canceled !== canceled) {
      throw new Error(data.error?.message || 'The change could not be confirmed. Refresh the status before trying again.');
    }
    adminCancellationDirty = false;
    setTestCancellationState(data);
    result.textContent = canceled ? 'The scheduled test is canceled. Volunteers will see the cancellation notice.' : 'Scheduled testing has been restored. Volunteers can access the site again.';
  } catch(error){ result.textContent = error.message || 'The change could not be confirmed. Please refresh the status.'; }
  finally { cancellationWrite = false; updateTestAdministrationUI(); }
}

function resetTestAdministration(){
  window.currentUserIsAdmin = false;
  cancellationAccessBlocked = true;
  cancellationRevision++;
  cancellationWrite = false;
  adminCancellationDirty = false;
  closeVolunteerOverlays();
  document.getElementById('app').inert = true;
  closeTestAdministration();
  document.getElementById('kill-screen').classList.remove('visible');
  updateTestAdministrationUI();
}

document.addEventListener('visibilitychange', () => {
  if(!document.hidden && !cancellationWrite) refreshTestCancellationStatus();
});

document.addEventListener('keydown', event => {
  const panel = document.getElementById('test-admin-backdrop');
  if(panel.hidden) return;
  if(event.key === 'Escape'){ event.preventDefault(); closeTestAdministration(); }
  if(event.key === 'Tab'){
    const controls = Array.from(panel.querySelectorAll('button:not([disabled]), input:not([disabled])')).filter(node => node.getClientRects().length);
    const first = controls[0], last = controls[controls.length - 1];
    if(event.shiftKey && document.activeElement === first){ event.preventDefault(); last?.focus(); }
    else if(!event.shiftKey && document.activeElement === last){ event.preventDefault(); first?.focus(); }
  }
});
