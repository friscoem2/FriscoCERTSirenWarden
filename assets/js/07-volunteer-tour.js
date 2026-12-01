/* A guided walkthrough. Practice controls only update this tour's local state. */
let tourCurrentSlide = 0;
let tourRequired = false;
let tourAcknowledged = 0;
let tourSaving = false;
let tourPracticedSignup = false;
let tourSavedInert = [];
let tourReturnFocus = null;
let tourExampleWindow = null;
let tourPractice = null;
let tourLegendSelection = 'urgent';
let tourTimingSelection = 'before';

const TOUR_LEGEND = [
  { key:'assigned', label:'Assigned', color:'#6b7280', number:'7', detail:'Reserved for a test. Available sirens are shown by default; after you sign up, the map focuses on your own assigned siren.' },
  { key:'active', label:'Active', color:'#10b981', number:'12', detail:'Recent volunteer activity, within 7 days. This siren may still need someone for the next test.' },
  { key:'attention', label:'Attention', color:'#f59e0b', number:'3', detail:'8 to 14 days since the most recent signup or report. Consider this siren if the location works for you.' },
  { key:'action', label:'Action', color:'#f97316', number:'24', detail:'15 to 21 days since the most recent signup or report. A volunteer would be especially helpful here.' },
  { key:'urgent', label:'Urgent', color:'#dc2626', number:'35', detail:'More than 21 days since the most recent signup or report. Give this location a look when choosing where to help.' },
];

function tourEscape(value){
  return String(value ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function tourDate(instant){
  return new Intl.DateTimeFormat('en-US', {
    timeZone:'America/Chicago', weekday:'long', month:'short', day:'numeric',
  }).format(new Date(instant));
}

function tourExample(){
  if (!tourExampleWindow) {
    const now = typeof assignmentNow === 'function' ? assignmentNow() : Date.now();
    const schedule = CertTestPeriod.schedule(now);
    tourExampleWindow = CertTestPeriod.testWindow(CertTestPeriod.centralDate(schedule.nextTestAt));
  }
  return tourExampleWindow;
}

function tourIcon(name){
  const paths = {
    pin:'<path d="M19 10c0 5-7 11-7 11S5 15 5 10a7 7 0 1 1 14 0Z"/><circle cx="12" cy="10" r="2.5"/>',
    clock:'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
    report:'<path d="M8 4H5v17h14V4h-3M9 2h6v5H9zM8 12h8M8 16h5"/>',
    location:'<path d="m21 3-6.5 18-3.7-7.8L3 9.5 21 3Z"/>',
    menu:'<path d="M4 6h16M4 12h16M4 18h16"/>',
    check:'<path d="m5 12 4 4L19 6"/>',
    weather:'<path d="M7 17h10a4 4 0 0 0 .5-8 6 6 0 0 0-11.3 1A3.5 3.5 0 0 0 7 17ZM8 20v1m4-1v1m4-1v1"/>',
    coverage:'<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="8"/><path d="M12 1v2m0 18v2M1 12h2m18 0h2"/>',
  };
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${paths[name] || paths.check}</svg>`;
}

const TOUR_SLIDES = [
  {
    title:'Your first siren test',
    body:() => `
      <div class="tour-hero">
        <span class="tour-eyebrow">Welcome to Frisco CERT</span>
        <h3>A small commitment.<br>A helpful observation.</h3>
        <p>Choose one siren, listen during its Wednesday test, and let us know what you noticed. We will walk you through it.</p>
        <div class="tour-journey">
          <div class="tour-journey-stop"><span class="tour-journey-icon">${tourIcon('pin')}</span><strong>Choose</strong><p>Reserve one siren</p></div>
          <span class="tour-journey-arrow" aria-hidden="true">→</span>
          <div class="tour-journey-stop"><span class="tour-journey-icon">${tourIcon('clock')}</span><strong>Listen &amp; inspect</strong><p>Listen at noon. Check the siren’s condition.</p></div>
          <span class="tour-journey-arrow" aria-hidden="true">→</span>
          <div class="tour-journey-stop"><span class="tour-journey-icon">${tourIcon('report')}</span><strong>Report</strong><p>Share what you noticed</p></div>
        </div>
      </div>
      <div class="tour-callout"><strong>All test times are at Noon, dependent on good weather.</strong> Tests are usually on Wednesdays, in Central time. Check the app before heading out in case testing has been canceled.</div>
      <p class="tour-caption">About four minutes. ${tourRequired ? 'Complete all seven steps and the two practice examples to unlock the map and earn your CERT-ified Awesome badge.' : 'Explore any step or close this guide anytime.'} Practice examples will not reserve sirens or send reports.</p>`,
  },
  {
    title:'Find a place to help',
    body:() => `
      <p class="tour-desc">Each numbered circle is a siren. Tap one on the real map to see its location, parking and access notes, and a photo when available.</p>
      <div class="tour-card">
        <div class="tour-card-heading"><span class="tour-eyebrow">Read the map</span><span class="tour-caption">Try a color below</span></div>
        <div class="tour-legend-options" role="group" aria-label="Siren activity colors">
          ${TOUR_LEGEND.map(item => `<button type="button" class="tour-legend-option" data-tour-legend="${item.key}" aria-pressed="${item.key === tourLegendSelection}" onclick="tourSelectLegend('${item.key}')"><span class="tour-example-pin" style="--pin-color:${item.color}">${item.number}</span><span>${item.label}</span></button>`).join('')}
        </div>
        <p id="tour-legend-detail" class="tour-feedback" role="status" aria-live="polite">${TOUR_LEGEND.find(item => item.key === tourLegendSelection).detail}</p>
      </div>
      <div class="tour-tip"><strong>Color shows volunteer activity.</strong> It does not tell you whether a siren is working. Your test report helps provide that information.</div>
      <p class="tour-desc">Choose a location you can get to before noon. <strong>Open in Google Maps</strong> in the siren popup helps you plan the trip.</p>`,
  },
  {
    title:'Reserve one siren',
    body:() => `
      <p class="tour-desc">On an available siren, choose <strong>Volunteer for This Siren</strong>, review the test date, confirm you plan to attend, and select <strong>Sign Up for This Siren</strong>.</p>
      <div class="tour-siren-demo">
        <div class="popup-header"><div class="popup-heading-row"><span class="popup-siren-id">Siren #12</span><span class="popup-badge badge-online">Online</span></div><div class="popup-title">Example • Community Park</div></div>
        <div class="popup-body">
          <span class="tour-practice-badge">Practice only</span>
          <div class="popup-row"><span class="popup-label">Last Tested</span><span class="popup-value">${tourDate(tourExample().testAt - 7*86400000)} · Noon Central</span></div>
          <div class="popup-row"><span class="popup-label">Next Test</span><span class="popup-value">${tourDate(tourExample().testAt)} · Noon Central</span></div>
          <div class="volunteer-urgency" style="background:#fef3c7;color:#92400e"><span class="urgency-dot" style="background:#f59e0b"></span>Needs Attention</div>
          <div class="info-box"><div class="info-box-label">📍 Location Notes</div>Practice location: beside the park entrance.</div>
          <div class="info-box"><div class="info-box-label">🚗 Parking / Access</div>Use the public lot. Observe from a safe, accessible spot.</div>
        </div>
        <div class="popup-footer">
          <button id="tour-reserve-example" class="popup-btn popup-btn-green" type="button" onclick="tourPracticeReservation()" ${tourPracticedSignup ? 'disabled' : ''}>${tourPracticedSignup ? 'Example reserved' : 'Volunteer for This Siren'}</button>
          <p id="tour-reservation-result" class="tour-feedback" role="status" aria-live="polite" ${tourPracticedSignup ? '' : 'hidden'}>${tourPracticedSignup ? 'Example reserved. No reservation was made here.' : ''}</p>
        </div>
      </div>
      <div class="tour-tip"><strong>One siren per test.</strong> After signup, the map focuses on your assigned siren. Its report button stays gray until that Wednesday at noon.</div>`,
  },
  {
    title:'Know the Wednesday rhythm',
    body:() => `
      <p class="tour-desc">The app handles the timing for you. Here are the three times to remember, all in Central time.</p>
      <ol class="tour-timeline">
        <li><span class="tour-time">Noon</span><div><strong>Your test and reporting begin</strong><p>Listen for your siren. Its report button becomes available.</p></div></li>
        <li><span class="tour-time">12:05 PM</span><div><strong>The next signup period opens</strong><p>If your report is complete, you can reserve a siren for the next test. New signups pause between noon and 12:05 PM.</p></div></li>
        <li><span class="tour-time">Following<br>Wednesday<br>12:05 PM</span><div><strong>Your report window ends</strong><p>A pending report keeps your map focused on that assignment, with a friendly reminder. Submitting it clears that restriction. If the window expires, the old assignment stops blocking your next signup.</p></div></li>
      </ol>
      <div class="tour-card">
        <span class="tour-eyebrow">Why is the report button gray?</span>
        <div class="tour-preview-switch" role="group" aria-label="Preview reporting availability">
          <button type="button" data-tour-timing="before" aria-pressed="${tourTimingSelection === 'before'}" onclick="tourPreviewTiming('before')">Before noon</button>
          <button type="button" data-tour-timing="noon" aria-pressed="${tourTimingSelection === 'noon'}" onclick="tourPreviewTiming('noon')">At noon</button>
        </div>
        <button id="tour-report-preview" class="tour-action tour-action-blue" type="button" onclick="tourRequired ? tourNext() : tourGoTo(4)" ${tourTimingSelection === 'before' ? 'disabled' : ''}>${tourTimingSelection === 'before' ? 'Reporting opens in 00:30:00' : 'Report on This Siren'}</button>
        <p id="tour-timing-detail" class="tour-caption">${tourTimingSelection === 'before' ? 'The gray button counts down to noon Central on your assigned Wednesday. At 00:00:00 it becomes Report on This Siren.' : 'The test has started. In this example, the button takes you to the practice report.'}</p>
      </div>
      <p class="tour-caption">Please report soon after the test while the details are fresh. Finishing before 12:05 PM still means waiting until 12:05 PM for the next signup period.</p>`,
  },
  {
    title:'Tell us what you noticed',
    body:() => `
      <p class="tour-desc">On your assigned siren, choose <strong>Report on This Siren</strong>. Your profile and assigned test date are already selected. The real form has two steps: what you heard, then any damage or site issues.</p>
      <div class="tour-report-demo">
        <div class="native-form-header"><span class="native-form-heading-icon">📋</span><div class="native-form-heading-copy"><span class="native-form-kicker">Practice only • Siren observation</span><span class="native-form-title">Report Siren #12</span><span class="native-form-subtitle">Example Community Park</span></div></div>
        <div class="tour-report-content">
        <div class="tour-card-heading"><span class="tour-eyebrow">Try a practice report</span><span class="tour-practice-badge">Nothing will be sent</span></div>
        <p class="tour-caption">Imagine the ${tourDate(tourExample().testAt)} noon test has just happened.</p>
        <div class="native-form-card"><span class="native-form-card-label">Signed in volunteer • Example</span><div class="native-profile-summary"><span class="native-summary-icon">👤</span><span class="native-summary-copy"><span class="native-summary-primary">Example Volunteer</span><span class="native-summary-secondary">volunteer@example.test</span></span></div></div>
        <div class="native-form-card"><span class="native-form-card-label">Selected warning siren</span><div class="native-siren-summary"><span class="native-summary-icon">🚨</span><span class="native-summary-copy"><span class="native-summary-primary">Siren #12 • Community Park</span><span class="native-summary-secondary">Practice assignment • No report will be sent</span></span></div></div>
        <div id="tour-practice-host">${tourPracticeMarkup()}</div>
        </div>
      </div>
      <div class="tour-tip"><strong>No sound? Not sure?</strong> Both <strong>No</strong> and <strong>Unsure</strong> are useful observations. On the real form, submit your report and look for the <strong>Report Submitted</strong> confirmation.</div>`,
  },
  {
    title:'Keep these tools handy',
    body:() => `
      <p class="tour-desc">The small controls at the lower right keep map tools within reach. The menu with three horizontal lines at the top left contains your profile and other options.</p>
      <div class="tour-tool-grid">
        <div class="tour-tool-card"><span class="tour-tool-icon">${tourIcon('location')}</span><div><strong>Locate Me</strong><p>Tap the location arrow at the bottom of the map controls. Allow location access to show your position. Tap again to turn it off.</p></div></div>
        <div class="tour-tool-card"><span class="tour-tool-icon">${tourIcon('weather')}</span><div><strong>Weather and radar</strong><p>Check the forecast from the menu. The radar control on the map opens radar and playback options.</p></div></div>
        <div class="tour-tool-card"><span class="tour-tool-icon">🎧</span><div><strong>Coverage circles</strong><p>A rough one mile visual guide, not a guarantee of what you will hear. Turn coverage mode off to open siren popups.</p></div></div>
        <div class="tour-tool-card"><span class="tour-tool-icon">${tourIcon('menu')}</span><div><strong>Your menu</strong><p>Tap your name for your profile, activity and badges. The menu also has the map legend, leaderboard, Report View and Suggestion Box.</p></div></div>
      </div>
      <div class="tour-callout"><strong>Testing Canceled?</strong> If the app shows that message, stay home and follow CERT guidance.</div>`,
  },
  {
    title:'You are ready to help',
    body:() => `
      <div class="tour-ready-mark">${tourIcon('check')}</div>
      <h3 class="tour-ready-title">You are the eyes and ears of your community.</h3>
      <ul class="tour-checklist">
        <li>${tourIcon('check')}<span>Reserve a siren for a Wednesday you can attend.</span></li>
        <li>${tourIcon('check')}<span>Read the access notes and arrive before noon Central.</span></li>
        <li>${tourIcon('check')}<span>Listen, observe, and submit your report afterward.</span></li>
      </ul>
      <details class="tour-help"><summary>Need help signing in later?</summary><p>Use your <strong>Better Impact username and password</strong>. On the login screen, <strong>Find Username</strong> searches using your CERT email. The <strong>Better Impact password reset</strong> link helps with a forgotten password.</p><p>Sessions last 30 minutes. If yours expires, sign back in and reopen your assigned siren.</p></details>
      <p class="tour-desc">Questions or account trouble? Email <a href="mailto:sworden@friscotexas.gov">sworden@friscotexas.gov</a>.</p>
      <p class="tour-caption">Reopen this guide anytime with the <strong>?</strong> map button or <strong>Volunteer Orientation</strong> in the menu.</p>`,
  },
];

function tourResetPractice(){
  tourPractice = { step:1, heard:'', damage:'', note:'', finished:false };
}

function tourPracticeMarkup(){
  if (!tourPractice) tourResetPractice();
  if (tourPractice.finished) return `<div class="tour-practice-complete"><span class="tour-complete-icon">${tourIcon('check')}</span><h3 tabindex="-1" id="tour-practice-heading">Practice complete</h3><p>No report was sent. On your real assignment, choose Submit Report and wait for the confirmation.</p><button type="button" class="tour-text-button" onclick="tourRestartPractice()">Try it again</button></div>`;
  const p = tourPractice;
  const choices = (field, values) => values.map(value => `<label class="tour-choice"><input type="radio" name="tour-${field}" value="${value}" ${p[field] === value ? 'checked' : ''} onchange="tourPracticeField('${field}',this.value)"><span>${value}</span></label>`).join('');
  return `<div class="tour-practice-step report-step-shell"><div class="report-step-header"><div><span class="report-step-eyebrow">Practice step ${p.step} of 2</span><span class="report-step-heading">Siren test report</span></div><div class="report-step-dots" aria-hidden="true"><span class="report-step-dot ${p.step === 1 ? 'is-active' : 'is-complete'}">1</span><span class="report-step-line"></span><span class="report-step-dot ${p.step === 2 ? 'is-active' : ''}">2</span></div></div><div class="report-step-progress-track"><span style="width:${p.step*50}%"></span></div>${p.step === 1 ? `<div class="native-field tour-example-date"><span class="native-field-label">Assigned test date</span><div class="report-date-selection">${tourDate(tourExample().testAt)} · Noon Central</div></div>` : ''}<h3 id="tour-practice-heading" tabindex="-1">${p.step === 1 ? 'Did you hear the siren at noon?' : 'Any damage or abnormalities?'}</h3>
    ${p.step === 1
      ? `<fieldset class="tour-choices"><legend class="tour-sr-only">Did you hear the siren?</legend>${choices('heard',['Yes','No','Unsure'])}</fieldset><button type="button" class="tour-action" onclick="tourPracticeNext()">Next: damage and site</button>`
      : `<fieldset class="tour-choices"><legend class="tour-sr-only">Did you see any damage or abnormalities?</legend>${choices('damage',['No','Yes'])}</fieldset><div id="tour-practice-issue" ${p.damage === 'Yes' ? '' : 'hidden'}><label class="tour-field-label" for="tour-practice-note">Describe an example issue</label><textarea id="tour-practice-note" rows="2" maxlength="250" placeholder="For example, vegetation blocks the view" oninput="tourPracticeField('note',this.value)">${tourEscape(p.note)}</textarea><p class="tour-caption">The real form has equipment and site checklists, plus space for other issues.</p></div><div class="tour-practice-actions"><button type="button" class="tour-text-button" onclick="tourPracticeBack()">Back to listening</button><button type="button" class="tour-action" onclick="tourFinishPractice()">Finish practice report</button></div>`}
    <p id="tour-practice-message" class="tour-validation" role="status" aria-live="polite"></p></div>`;
}

function tourRenderPractice(){
  const host = document.getElementById('tour-practice-host');
  if (!host) return;
  host.innerHTML = tourPracticeMarkup();
  document.getElementById('tour-practice-heading')?.focus({ preventScroll:true });
}

function tourPracticeField(field, value){
  if (!tourPractice) tourResetPractice();
  if (field === 'heard' && ['Yes','No','Unsure'].includes(value)) tourPractice.heard = value;
  if (field === 'damage' && ['Yes','No'].includes(value)) {
    tourPractice.damage = value;
    const issue = document.getElementById('tour-practice-issue');
    if (issue) issue.hidden = value !== 'Yes';
  }
  if (field === 'note') tourPractice.note = String(value || '').slice(0,250);
  const message = document.getElementById('tour-practice-message');
  if (message) message.textContent = '';
}

function tourPracticeNext(){
  if (!tourPractice?.heard) {
    document.getElementById('tour-practice-message').textContent = 'Choose Yes, No, or Unsure to continue.';
    return;
  }
  tourPractice.step = 2;
  tourRenderPractice();
}

function tourPracticeBack(){ tourPractice.step = 1; tourRenderPractice(); }
function tourRestartPractice(){ tourResetPractice(); tourRenderPractice(); }
function tourFinishPractice(){
  const message = document.getElementById('tour-practice-message');
  if (!tourPractice?.damage) { message.textContent = 'Choose whether you noticed any damage or abnormalities.'; return; }
  if (tourPractice.damage === 'Yes' && !tourPractice.note.trim()) { message.textContent = 'Add a short example issue, or choose No if you did not notice one.'; return; }
  tourPractice.finished = true;
  document.getElementById('tour-save-message').textContent = '';
  tourRenderPractice();
}

function tourPracticeReservation(){
  tourPracticedSignup = true;
  document.getElementById('tour-save-message').textContent = '';
  const result = document.getElementById('tour-reservation-result');
  result.hidden = false;
  result.textContent = `Example reserved for ${tourDate(tourExample().testAt)}. On the real map, you would now see your assigned siren. No reservation was made here.`;
  const button = document.getElementById('tour-reserve-example');
  button.textContent = 'Example reserved';
  button.disabled = true;
}

function tourSelectLegend(key){
  const item = TOUR_LEGEND.find(entry => entry.key === key);
  if (!item) return;
  tourLegendSelection = key;
  document.querySelectorAll('[data-tour-legend]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.tourLegend === key)));
  document.getElementById('tour-legend-detail').textContent = item.detail;
}

function tourPreviewTiming(value){
  if (!['before','noon'].includes(value)) return;
  tourTimingSelection = value;
  document.querySelectorAll('[data-tour-timing]').forEach(button => button.setAttribute('aria-pressed',String(button.dataset.tourTiming === value)));
  document.getElementById('tour-report-preview').disabled = value === 'before';
  document.getElementById('tour-report-preview').textContent = value === 'before' ? 'Reporting opens in 00:30:00' : 'Report on This Siren';
  document.getElementById('tour-timing-detail').textContent = value === 'before'
    ? 'The gray button counts down to noon Central on your assigned Wednesday. At 00:00:00 it becomes Report on This Siren.'
    : 'The test has started. In this example, the button takes you to the practice report.';
}

function openTour({ required = false,step = 0 } = {}){
  const backdrop = document.getElementById('tour-backdrop');
  if (backdrop.classList.contains('open')) return;
  tourReturnFocus = document.activeElement;
  tourRequired = required;
  tourAcknowledged = Math.max(0,Math.min(6,Number(step) || 0));
  tourCurrentSlide = required ? tourAcknowledged : 0;
  tourPracticedSignup = required && tourAcknowledged >= 3;
  tourSavedInert = ['app','kill-screen','login-screen'].map(id => {
    const node = document.getElementById(id);
    const previous = node.inert;
    node.inert = true;
    return { node,previous };
  });
  document.getElementById('tour-close').hidden = required;
  tourExampleWindow = null;
  tourLegendSelection = 'urgent';
  tourTimingSelection = 'before';
  tourResetPractice();
  backdrop.classList.add('open');
  backdrop.setAttribute('aria-hidden','false');
  renderTourSlide();
}

function closeTour(){
  if(tourRequired && window.orientationRequired) return;
  const backdrop = document.getElementById('tour-backdrop');
  if (!backdrop.classList.contains('open')) return;
  backdrop.classList.remove('open');
  tourSavedInert.forEach(({ node,previous }) => { node.inert = previous; });
  tourSavedInert = [];
  tourRequired = false;
  backdrop.setAttribute('aria-hidden','true');
  tourSaving = false;
  const previous = tourReturnFocus;
  tourReturnFocus = null;
  if (previous?.isConnected && previous.getClientRects().length) previous.focus();
  else document.getElementById('tour-btn')?.focus();
}

function tourBgClose(event){ if (event.target === document.getElementById('tour-backdrop')) closeTour(); }

function renderTourSlide(){
  const slide = TOUR_SLIDES[tourCurrentSlide];
  const total = TOUR_SLIDES.length;
  document.getElementById('tour-step-label').textContent = `Step ${tourCurrentSlide + 1} of ${total}`;
  document.getElementById('tour-title').textContent = slide.title;
  document.getElementById('tour-progress-fill').style.width = `${(tourCurrentSlide + 1) / total * 100}%`;
  document.getElementById('tour-progress').setAttribute('aria-valuenow',String(tourCurrentSlide + 1));
  document.getElementById('tour-progress').setAttribute('aria-valuemax',String(total));
  const body = document.getElementById('tour-body');
  body.innerHTML = slide.body();
  body.scrollTop = 0;
  document.getElementById('tour-prev').disabled = tourCurrentSlide === 0;
  const next = document.getElementById('tour-next');
  next.textContent = tourCurrentSlide === total - 1 ? (tourRequired ? 'Complete orientation' : 'Return to map') : 'Next';
  next.disabled = tourSaving;
  document.getElementById('tour-prev').disabled ||= tourSaving;
  document.getElementById('tour-save-message').textContent = '';
  next.classList.toggle('finish',tourCurrentSlide === total - 1);
  document.getElementById('tour-dots').innerHTML = TOUR_SLIDES.map((entry,index) => `<button class="tour-dot-pip" type="button" onclick="tourGoTo(${index})" aria-label="Step ${index + 1}: ${tourEscape(entry.title)}" ${index === tourCurrentSlide ? 'aria-current="step"' : ''} ${tourRequired && index > tourAcknowledged ? 'disabled' : ''}>${index + 1}</button>`).join('');
  document.getElementById('tour-title').focus({ preventScroll:true });
}

function tourGoTo(index){
  if (tourSaving || (tourRequired && index > tourAcknowledged)) return;
  if (!Number.isInteger(index) || index < 0 || index >= TOUR_SLIDES.length) return;
  tourCurrentSlide = index;
  renderTourSlide();
}
async function tourNext(){
  if(tourSaving) return;
  if(!tourRequired) { if(tourCurrentSlide === TOUR_SLIDES.length-1) closeTour(); else tourGoTo(tourCurrentSlide+1); return; }
  const message = document.getElementById('tour-save-message');
  if(tourCurrentSlide === 2 && !tourPracticedSignup) { message.textContent = 'Try the example signup before continuing.'; return; }
  if(tourCurrentSlide === 4 && !tourPractice?.finished) { message.textContent = 'Finish the two step practice report before continuing.'; return; }
  tourSaving = true;
  document.getElementById('tour-next').disabled = true;
  document.getElementById('tour-prev').disabled = true;
  const owner = window.currentUserProfile?.Username;
  try {
    const response = await fetch('/api/orientation',{ method:'POST',credentials:'same-origin',cache:'no-store',headers:{ 'Content-Type':'application/json',Accept:'application/json' },body:JSON.stringify({ step:tourCurrentSlide+1 }) });
    const data = await response.json();
    if(response.status === 401){ expireLocalSession('Please sign in again to continue orientation.'); return; }
    if(owner !== window.currentUserProfile?.Username || !window.orientationRequired) return;
    if(!response.ok) throw new Error(data.error?.message || 'Your progress could not be saved. Please try again.');
    if(data.expiresAt) { sessionExpiresAt = data.expiresAt; scheduleSessionExpiry(); }
    window.orientationStep = Number(data.orientationStep || 0);
    if(data.orientationRequired === false){
      window.orientationRequired = false;
      closeTour();
      if(typeof applyScheduledTestAccess === 'function') applyScheduledTestAccess(true);
      if(data.progress && typeof queueProfileCelebrations === 'function') queueProfileCelebrations(data.progress);
    } else {
      tourAcknowledged = Math.max(tourAcknowledged,window.orientationStep);
      tourSaving = false;
      tourGoTo(tourCurrentSlide+1);
    }
  } catch(error){ message.textContent = error.message || 'Your progress could not be saved. Please try again.'; }
  finally {
    tourSaving = false;
    document.getElementById('tour-next').disabled = false;
    document.getElementById('tour-prev').disabled = tourCurrentSlide === 0;
  }
}
function tourPrev(){ tourGoTo(tourCurrentSlide - 1); }

document.addEventListener('keydown',event => {
  const backdrop = document.getElementById('tour-backdrop');
  if (!backdrop.classList.contains('open')) return;
  if (event.key === 'Escape') { event.preventDefault(); closeTour(); return; }
  if (event.key !== 'Tab') return;
  const controls = Array.from(backdrop.querySelectorAll('button:not([disabled]), a[href], input:not([disabled]), textarea:not([disabled]), summary')).filter(control => control.getClientRects().length > 0);
  if (!controls.length) return;
  const first = controls[0], last = controls[controls.length - 1];
  if (event.shiftKey && (document.activeElement === first || document.activeElement === document.getElementById('tour-title'))) {
    event.preventDefault(); last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault(); first.focus();
  }
});
