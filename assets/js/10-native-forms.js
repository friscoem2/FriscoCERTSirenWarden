/* =====================================================
   NATIVE CERT FORMS
   Sign-up, siren report, and suggestion submission UI.
   ===================================================== */
(() => {
  const FORM_ENDPOINT = '/api/forms';
  let formState = { type: '', siren: null, submitting: false };
  let reportCalendarMonth = null;
  let reportStep = 1;

  const SIREN_DAMAGE_OPTIONS = [
    'Physical damage to the siren housing',
    'Visible leaning or misalignment',
    'Missing, loose, or broken components',
    'Graffiti or vandalism',
    'Bird nests or animal activity',
    'Corrosion or rust',
    'Wiring or electrical components exposed',
    'Siren appears unstable or unsafe',
  ];

  const SITE_DAMAGE_OPTIONS = [
    'Cracked or damaged concrete pad',
    'Leaning pole or support structure',
    'Erosion or ground instability',
    'Obstructions around the siren (vegetation, debris, etc.)',
    'Graffiti or vandalism in the area',
    'Damaged fencing, signage, or nearby structures',
    'Bird nests or animal activity',
    'Flooding, standing water, or drainage issues',
  ];

  const SUGGESTION_TYPES = [
    ['bug', 'Bug / Something not working', 'Something is broken or behaving unexpectedly.'],
    ['improvement', 'Improvement idea', 'A better way to handle something that already exists.'],
    ['feature', 'New feature request', 'Something new you would like the app to do.'],
    ['map', 'Map / siren information issue', 'Incorrect location, status, name, or siren information.'],
    ['process', 'Sign-up or reporting process', 'Feedback about volunteering or submitting reports.'],
  ];

  const SYSTEM_AREAS = [
    'Login screen',
    'Main map',
    'Siren popup',
    'Volunteer sign-up form',
    'Report form',
    'Leaderboard',
    'Weather',
    'Mobile layout',
    "I don't know!",
  ];

  const IMPORTANCE_OPTIONS = [
    ['nice', 'Nice to have 😄'],
    ['helpful', 'Helpful 🙏'],
    ['important', 'Important ❗'],
    ['urgent', 'Urgent 🚨'],
  ];

  function htmlEscape(value) {
    return String(value ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  function currentProfile() {
    return window.currentUserProfile || {};
  }

  function profileName(profile = currentProfile()) {
    const first = String(profile.FirstName || profile['First Name'] || '').trim();
    const last = String(profile.LastName || profile['Last Name'] || '').trim();
    const combined = `${first} ${last}`.trim();
    return combined || String(profile.Name || profile['Public Name'] || profile.Username || 'CERT Volunteer').trim();
  }

  function profileEmail(profile = currentProfile()) {
    return String(profile.EmailAddress || profile.Email || profile['Email Address'] || '').trim();
  }

  function profileUsername(profile = currentProfile()) {
    return String(profile.Username || '').trim();
  }

  function findSiren(sirenId, sirenName = '') {
    const target = String(sirenId ?? '').trim();
    const source = Array.isArray(window.allSirens) ? window.allSirens : (typeof allSirens !== 'undefined' ? allSirens : []);
    const match = source.find(item => String(item.id ?? '').trim() === target);
    return match || {
      id: target,
      friendlyName: String(sirenName || '').trim() || `Siren #${target}`,
      currentSignup: '',
    };
  }

  function normalizedEmail(value) {
    return String(value || '').trim().toLowerCase();
  }

  function canCurrentUserReport(sirenOrId) {
    const siren = typeof sirenOrId === 'object' && sirenOrId
      ? sirenOrId
      : findSiren(sirenOrId);
    const state = currentTestPeriodState();
    return Boolean(state.reportDue && String(state.reportAssignment?.id || '') === String(siren?.id || ''));
  }

  function summaryCards(siren, options = {}) {
    const profile = currentProfile();
    const name = profileName(profile);
    const email = profileEmail(profile) || 'No email on CERT Members profile';
    const sirenLabel = siren
      ? `Siren #${htmlEscape(siren.id)} — ${htmlEscape(siren.friendlyName || siren.systemName || 'Unnamed Siren')}`
      : '';

    return `
      <div class="native-form-card">
        <span class="native-form-card-label">Signed-in volunteer</span>
        <div class="native-profile-summary">
          <span class="native-summary-icon">👤</span>
          <span class="native-summary-copy">
            <span class="native-summary-primary">${htmlEscape(name)}</span>
            <span class="native-summary-secondary">${htmlEscape(email)}</span>
          </span>
          <span class="native-trusted-pill">✓ Profile verified</span>
        </div>
      </div>
      ${siren ? `
      <div class="native-form-card">
        <span class="native-form-card-label">Selected warning siren</span>
        <div class="native-siren-summary">
          <span class="native-summary-icon">🚨</span>
          <span class="native-summary-copy">
            <span class="native-summary-primary">${sirenLabel}</span>
            <span class="native-summary-secondary">${htmlEscape(options.sirenNote || 'Selected from the map')}</span>
          </span>
        </div>
      </div>` : ''}`;
  }

  function setHeading(icon, kicker, title, subtitle) {
    document.getElementById('native-form-icon').textContent = icon;
    document.getElementById('native-form-kicker').textContent = kicker;
    document.getElementById('native-form-title').textContent = title;
    document.getElementById('native-form-subtitle').textContent = subtitle;
  }

  function openModal() {
    const modal = document.getElementById('native-form-modal');
    updateNativeFormViewport();
    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';
    if (typeof closeAppMenu === 'function') closeAppMenu(false);
    requestAnimationFrame(() => {
      const scroll = document.getElementById('native-form-scroll');
      if (scroll) scroll.scrollTop = 0;
    });
  }

  function closeNativeForm(options = {}) {
    if (formState.submitting && !options.force) return;
    const modal = document.getElementById('native-form-modal');
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';
    formState = { type: '', siren: null, submitting: false };
    if (options.refresh !== false && typeof softRefresh === 'function') softRefresh();
  }

  function closeNativeFormFromBackdrop(event) {
    if (event.target === document.getElementById('native-form-modal')) closeNativeForm({ refresh: false });
  }

  function openSignupForm(sirenId, sirenName = '') {
    if(currentProfile().AuthProvider === 'local-admin'){
      showTransientFormError('Please use your personal CERT login for volunteer signups and reports so they are credited to you.', 'Volunteer account needed');
      return;
    }
    const siren = findSiren(sirenId, sirenName);
    if(isAdminOnlySiren(siren) && !window.currentUserIsAdmin){
      showTransientFormError('Siren 27 is reserved for administrators and is unavailable for volunteer signup.', 'Signup availability');
      return;
    }
    const state = currentTestPeriodState();
    if (!state.canSignup || !isSirenAvailableForSignup(siren)) {
      showTransientFormError(state.reportDue
        ? 'Please submit your pending report before signing up again. Reports are due the day of the test, and late reports are still welcome.'
        : state.hasTestPeriodSignup ? 'You are already signed up for this test period. Only one siren may be reserved per test.'
        : !state.schedule.signupOpen ? 'Signups for the next test open Wednesday at 12:05 PM Central.'
        : 'This siren is already reserved for the selected test. Please choose another siren.', 'Signup availability');
      return;
    }
    formState = { type: 'signup', siren, submitting: false, testDate: state.schedule.signupTestDate };
    setHeading('🙋', 'Volunteer sign-up', `Siren #${siren.id}`, siren.friendlyName || 'Outdoor warning siren');

    document.getElementById('native-form-scroll').innerHTML = `
      <form class="native-form-inner" data-form-type="signup" onsubmit="submitNativeForm(event)" novalidate>
        <div class="native-form-intro">
          You are volunteering to observe <strong>Siren #${htmlEscape(siren.id)}</strong> on <strong>${htmlEscape(CertTestPeriod.displayDate(formState.testDate))} at noon Central</strong>. Your name and email come from your CERT profile.
        </div>
        ${summaryCards(siren, { sirenNote: 'This siren will be tied to your account for reporting.' })}
        <div class="native-form-section">
          <div class="native-form-section-title">Before you submit</div>
          <p class="native-form-help">Your submission will reserve this siren under your logged-in account. The siren ID and username are also stored behind the scenes so future reports can be matched correctly.</p>
          <div class="native-check-row">
            <input id="signup-confirm" name="confirm" type="checkbox" required>
            <label for="signup-confirm"><span class="native-check-mark"></span><span>I confirm that I intend to observe this siren during the scheduled test.</span></label>
          </div>
        </div>
        ${formErrorBlock()}
        ${submitActions('Sign Up for This Siren', '🙋')}
      </form>`;
    openModal();
  }

  function startOfLocalDay(date = new Date()) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  }

  function localIsoDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  function parseLocalIsoDate(value) {
    const match = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!match) return null;
    const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  function mostRecentWednesdayDate(base = new Date()) {
    const date = parseLocalIsoDate(CertTestPeriod.centralDate(base.getTime()));
    const daysSinceWednesday = (date.getDay() - 3 + 7) % 7;
    date.setDate(date.getDate() - daysSinceWednesday);
    return date;
  }

  function mostRecentWednesdayIso() {
    return localIsoDate(mostRecentWednesdayDate());
  }

  function reportDateLabel(value) {
    const date = parseLocalIsoDate(value);
    if (!date) return 'Choose a Wednesday';
    return new Intl.DateTimeFormat('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
      year: 'numeric',
    }).format(date);
  }

  function isValidObservationWednesday(value) {
    const date = parseLocalIsoDate(value);
    if (!date || date.getDay() !== 3) return false;
    return value === formState.testDate;
  }

  function renderReportCalendar() {
    const daysRoot = document.getElementById('report-calendar-days');
    const monthLabel = document.getElementById('report-calendar-month');
    const nextButton = document.querySelector('[data-report-calendar-shift="1"]');
    const input = document.getElementById('report-date');
    if (!daysRoot || !monthLabel || !input) return;

    const selected = parseLocalIsoDate(input.value) || mostRecentWednesdayDate();
    if (!reportCalendarMonth) {
      reportCalendarMonth = new Date(selected.getFullYear(), selected.getMonth(), 1);
    }

    const year = reportCalendarMonth.getFullYear();
    const month = reportCalendarMonth.getMonth();
    const firstDay = new Date(year, month, 1);
    const daysInMonth = new Date(year, month + 1, 0).getDate();
    const today = startOfLocalDay();
    const currentMonth = new Date(today.getFullYear(), today.getMonth(), 1);

    monthLabel.textContent = new Intl.DateTimeFormat('en-US', {
      month: 'long',
      year: 'numeric',
    }).format(firstDay);

    if (nextButton) {
      const nextMonth = new Date(year, month + 1, 1);
      nextButton.disabled = nextMonth.getTime() > currentMonth.getTime();
    }

    const cells = [];
    for (let i = 0; i < firstDay.getDay(); i += 1) {
      cells.push('<span class="report-calendar-day is-empty" aria-hidden="true"></span>');
    }

    for (let day = 1; day <= daysInMonth; day += 1) {
      const date = new Date(year, month, day);
      const iso = localIsoDate(date);
      const isWednesday = date.getDay() === 3;
      const isFuture = date.getTime() > today.getTime();
      const selectable = isValidObservationWednesday(iso);
      const isSelected = iso === input.value;
      const classes = [
        'report-calendar-day',
        isWednesday ? 'is-wednesday' : 'is-disabled-day',
        isFuture ? 'is-future' : '',
        isSelected ? 'is-selected' : '',
      ].filter(Boolean).join(' ');
      const title = selectable
        ? `Select ${reportDateLabel(iso)}`
        : (isFuture ? 'Future dates are not available' : 'Only Wednesdays are available');

      cells.push(`<button type="button" class="${classes}" data-report-date="${iso}" ${selectable ? '' : 'disabled'} aria-pressed="${isSelected ? 'true' : 'false'}" title="${title}">${day}</button>`);
    }

    daysRoot.innerHTML = cells.join('');
    const display = document.getElementById('report-date-display');
    if (display) display.textContent = reportDateLabel(input.value);
  }

  function setReportObservationDate(value) {
    if (!isValidObservationWednesday(value)) return;
    const input = document.getElementById('report-date');
    if (!input) return;
    input.value = value;
    const date = parseLocalIsoDate(value);
    reportCalendarMonth = new Date(date.getFullYear(), date.getMonth(), 1);
    renderReportCalendar();
    clearFormError();
  }

  function shiftReportCalendar(delta) {
    if (!reportCalendarMonth) reportCalendarMonth = new Date(mostRecentWednesdayDate().getFullYear(), mostRecentWednesdayDate().getMonth(), 1);
    const candidate = new Date(reportCalendarMonth.getFullYear(), reportCalendarMonth.getMonth() + Number(delta || 0), 1);
    const today = startOfLocalDay();
    const currentMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    if (candidate.getTime() > currentMonth.getTime()) return;
    reportCalendarMonth = candidate;
    renderReportCalendar();
  }

  function validateReportStep(form, step, options = {}) {
    const showErrors = options.showErrors !== false;
    if (step === 1) {
      const dateValue = String(form.elements.observationDate?.value || '');
      if (!isValidObservationWednesday(dateValue)) {
        if (showErrors) showFormError('Choose a Wednesday on or before today for the observation date.');
        return false;
      }
      if (!selectedValue(form, 'heardSiren')) {
        if (showErrors) showFormError('Select whether you heard the siren during the noon test.');
        return false;
      }
      return true;
    }

    if (step === 2) {
      if (!selectedValue(form, 'damageOverall')) {
        if (showErrors) showFormError('Select whether you saw any damage, vandalism, or abnormalities.');
        return false;
      }
      return true;
    }

    return true;
  }

  function setReportStep(step, options = {}) {
    const nextStep = Number(step) === 2 ? 2 : 1;
    reportStep = nextStep;
    document.querySelectorAll('[data-report-step]').forEach(panel => {
      const active = Number(panel.dataset.reportStep) === nextStep;
      panel.classList.toggle('is-active', active);
      panel.setAttribute('aria-hidden', active ? 'false' : 'true');
    });

    const label = document.getElementById('report-step-label');
    if (label) label.textContent = `Step ${nextStep} of 2`;
    const progress = document.getElementById('report-step-progress');
    if (progress) progress.style.width = `${nextStep * 50}%`;
    document.querySelectorAll('[data-report-step-dot]').forEach(dot => {
      const dotStep = Number(dot.dataset.reportStepDot);
      dot.classList.toggle('is-active', dotStep === nextStep);
      dot.classList.toggle('is-complete', dotStep < nextStep);
    });

    const stepOneActions = document.getElementById('report-step-one-actions');
    const stepTwoActions = document.getElementById('report-step-two-actions');
    if (stepOneActions) stepOneActions.classList.toggle('is-hidden', nextStep !== 1);
    if (stepTwoActions) stepTwoActions.classList.toggle('is-hidden', nextStep !== 2);

    if (options.scroll !== false) {
      requestAnimationFrame(() => {
        const shell = document.getElementById('report-step-shell');
        const scroll = document.getElementById('native-form-scroll');
        if (shell && scroll) {
          scroll.scrollTo({ top: Math.max(0, shell.offsetTop - 8), behavior: 'smooth' });
        }
      });
    }
  }

  function goToNextReportStep() {
    const form = document.querySelector('form[data-form-type="report"]');
    if (!form) return;
    clearFormError();
    if (!validateReportStep(form, 1, { showErrors: true })) return;
    setReportStep(2);
  }

  function initializeReportUx() {
    reportStep = 1;
    const selected = parseLocalIsoDate(document.getElementById('report-date')?.value) || mostRecentWednesdayDate();
    reportCalendarMonth = new Date(selected.getFullYear(), selected.getMonth(), 1);

    document.getElementById('report-calendar-days')?.addEventListener('click', event => {
      const button = event.target.closest('[data-report-date]');
      if (!button || button.disabled) return;
      setReportObservationDate(button.dataset.reportDate);
    });
    document.querySelectorAll('[data-report-calendar-shift]').forEach(button => {
      button.addEventListener('click', () => shiftReportCalendar(Number(button.dataset.reportCalendarShift || 0)));
    });
    document.getElementById('report-next-button')?.addEventListener('click', goToNextReportStep);
    document.getElementById('report-previous-button')?.addEventListener('click', () => {
      clearFormError();
      setReportStep(1);
    });

    renderReportCalendar();
    setReportStep(1, { scroll: false });
  }

  function damageCheckboxes(groupName, options) {
    return options.map((option, index) => {
      const id = `${groupName}-${index}`;
      return `<div class="native-check-row">
        <input id="${id}" name="${groupName}" type="checkbox" value="${htmlEscape(option)}">
        <label for="${id}"><span class="native-check-mark"></span><span>${htmlEscape(option)}</span></label>
      </div>`;
    }).join('');
  }

  function openReportForm(sirenId, sirenName = '') {
    if(currentProfile().AuthProvider === 'local-admin'){
      showTransientFormError('Please use your personal CERT login for volunteer signups and reports so they are credited to you.', 'Volunteer account needed');
      return;
    }
    const siren = findSiren(sirenId, sirenName);
    if (!canCurrentUserReport(siren)) {
      showTransientFormError(
        'Reporting opens at noon Central on your assigned Wednesday. Please report the same day; late reports are still welcome while your assignment is active. Please use the siren with a report due under your account.', 'Report availability'
      );
      return;
    }

    const assignment = currentTestPeriodState().reportAssignment;
    formState = { type: 'report', siren, submitting: false, testDate: assignment.testDate };
    const defaultObservationDate = assignment.testDate;
    setHeading('📋', 'Siren observation', `Report Siren #${siren.id}`, siren.friendlyName || 'Outdoor warning siren');
    document.getElementById('native-form-scroll').innerHTML = `
      <form class="native-form-inner" data-form-type="report" onsubmit="submitNativeForm(event)" novalidate>
        <div class="native-form-intro">
          ${currentTestPeriodState().reportLate ? 'Thanks for catching up! Your report is late and still welcome.' : 'Please submit your report by the end of the test day (Central).'} Share what you observed during the scheduled noon test. Your identity and assigned siren are verified from your active login session.
        </div>
        ${summaryCards(siren, { sirenNote: 'Verified as your current assignment' })}

        <div class="report-step-shell" id="report-step-shell">
          <div class="report-step-header">
            <div>
              <span class="report-step-eyebrow" id="report-step-label">Step 1 of 2</span>
              <span class="report-step-heading">Siren test report</span>
            </div>
            <div class="report-step-dots" aria-hidden="true">
              <span class="report-step-dot is-active" data-report-step-dot="1">1</span>
              <span class="report-step-line"></span>
              <span class="report-step-dot" data-report-step-dot="2">2</span>
            </div>
          </div>
          <div class="report-step-progress-track" aria-hidden="true"><span id="report-step-progress"></span></div>

          <div class="report-step-stage">
            <section class="native-form-section report-step-panel is-active" data-report-step="1" aria-hidden="false">
              <div class="native-form-section-title">Test observation</div>
              <div class="native-field">
                <span class="native-field-label">What day is your observation? <span class="native-required">*</span></span>
                <input id="report-date" name="observationDate" type="hidden" value="${defaultObservationDate}">
                <div class="report-date-selection" id="report-date-display">${htmlEscape(reportDateLabel(defaultObservationDate))}</div>
                <div class="report-calendar" aria-label="Observation date calendar. Only Wednesdays can be selected.">
                  <div class="report-calendar-header">
                    <button type="button" class="report-calendar-nav" data-report-calendar-shift="-1" aria-label="Previous month">‹</button>
                    <strong id="report-calendar-month"></strong>
                    <button type="button" class="report-calendar-nav" data-report-calendar-shift="1" aria-label="Next month">›</button>
                  </div>
                  <div class="report-calendar-weekdays" aria-hidden="true">
                    <span>Su</span><span>Mo</span><span>Tu</span><span>We</span><span>Th</span><span>Fr</span><span>Sa</span>
                  </div>
                  <div class="report-calendar-grid" id="report-calendar-days"></div>
                  <p class="report-calendar-note">This report is for your assigned test date. Only that date is selectable.</p>
                </div>
              </div>
              <div class="native-field">
                <span class="native-field-label">Did you hear the siren during the test at noon? <span class="native-required">*</span></span>
                <div class="native-segmented" style="--segment-count:3">
                  <input id="heard-yes" type="radio" name="heardSiren" value="Yes" required><label for="heard-yes">🔊 Yes</label>
                  <input id="heard-no" type="radio" name="heardSiren" value="No"><label for="heard-no">🔇 No</label>
                  <input id="heard-unsure" type="radio" name="heardSiren" value="Unsure"><label for="heard-unsure">🤔 Unsure</label>
                </div>
              </div>
            </section>

            <section class="native-form-section report-step-panel" data-report-step="2" aria-hidden="true">
              <div class="native-form-section-title">Damage and abnormalities</div>
              <p class="native-form-help">Include anything unusual about the siren equipment or the surrounding site.</p>
              <div class="native-field">
                <span class="native-field-label">Did you see any damage, vandalism, or abnormalities? <span class="native-required">*</span></span>
                <div class="native-segmented">
                  <input id="damage-no" type="radio" name="damageOverall" value="No" required onchange="toggleDamageDetails(false)"><label for="damage-no">✅ No issues</label>
                  <input id="damage-yes" type="radio" name="damageOverall" value="Yes" onchange="toggleDamageDetails(true)"><label for="damage-yes">⚠️ Yes</label>
                </div>
              </div>

              <div id="native-damage-groups" class="native-damage-groups is-hidden">
                <div class="native-subsection">
                  <div class="native-subsection-title">Issues with the siren itself</div>
                  <div class="native-check-list">${damageCheckboxes('sirenDamage', SIREN_DAMAGE_OPTIONS)}</div>
                  <div class="native-field" style="margin-top:9px">
                    <label class="native-field-label" for="siren-damage-other">Other siren issue</label>
                    <input class="native-input" id="siren-damage-other" name="sirenDamageOther" type="text" maxlength="250" placeholder="Describe another issue">
                  </div>
                </div>
                <div class="native-subsection">
                  <div class="native-subsection-title">Issues with the surrounding site</div>
                  <div class="native-check-list">${damageCheckboxes('siteDamage', SITE_DAMAGE_OPTIONS)}</div>
                  <div class="native-field" style="margin-top:9px">
                    <label class="native-field-label" for="site-damage-other">Other site issue</label>
                    <input class="native-input" id="site-damage-other" name="siteDamageOther" type="text" maxlength="250" placeholder="Describe another issue">
                  </div>
                </div>
              </div>
            </section>
          </div>
        </div>

        ${formErrorBlock()}
        <div class="native-form-actions report-form-actions">
          <div id="report-step-one-actions">
            <button class="native-submit-button" id="report-next-button" type="button"><span>Next</span><span>→</span></button>
          </div>
          <div class="report-step-two-actions is-hidden" id="report-step-two-actions">
            <button class="report-previous-button" id="report-previous-button" type="button"><span>←</span><span>Previous</span></button>
            <button class="native-submit-button report-final-submit" id="native-submit-button" type="submit"><span>📋</span><span>Submit Report</span></button>
          </div>
        </div>
      </form>`;
    initializeReportUx();
    openModal();
  }

  function suggestionChoices(name, options, extraClass = '') {
    return `<div class="native-choice-grid ${extraClass}">` + options.map(([value, title, note], index) => {
      const id = `${name}-${index}`;
      return `<div class="native-choice">
        <input id="${id}" type="radio" name="${name}" value="${htmlEscape(value)}" required>
        <label for="${id}"><span class="native-choice-mark"></span><span><span class="native-choice-title">${htmlEscape(title)}</span>${note ? `<span class="native-choice-note">${htmlEscape(note)}</span>` : ''}</span></label>
      </div>`;
    }).join('') + '</div>';
  }

  function openSuggestionBox() {
    const profile = currentProfile();
    formState = { type: 'suggestion', siren: null, submitting: false };
    setHeading('🗳️', 'Help improve the app', 'Have a Suggestion?', 'Ideas, issues, and feature requests');
    document.getElementById('native-form-scroll').innerHTML = `
      <form class="native-form-inner" data-form-type="suggestion" onsubmit="submitNativeForm(event)" novalidate>
        <div class="native-form-intro">
          We’d love your feedback. If you have an idea, notice something confusing, or want to suggest a feature, submit it here. Your input helps us improve the Frisco Outdoor Warning Siren Map.
        </div>

        <div class="native-form-section">
          <div class="native-form-section-title">Your information</div>
          <p class="native-form-help">These fields are prefilled from your profile, but both are optional. Clear them to submit without including your name or email.</p>
          <div class="native-field">
            <label class="native-field-label" for="suggestion-name">Name <span class="native-optional">(Optional)</span></label>
            <input class="native-input" id="suggestion-name" name="name" type="text" maxlength="160" value="${htmlEscape(profileName(profile))}" autocomplete="name">
          </div>
          <div class="native-field">
            <label class="native-field-label" for="suggestion-email">Email <span class="native-optional">(Optional)</span></label>
            <input class="native-input" id="suggestion-email" name="email" type="email" maxlength="254" value="${htmlEscape(profileEmail(profile))}" autocomplete="email">
          </div>
        </div>

        <div class="native-form-section">
          <div class="native-form-section-title">Suggestion type</div>
          ${suggestionChoices('suggestionType', SUGGESTION_TYPES)}
        </div>

        <div class="native-form-section">
          <div class="native-form-section-title">Part of the system</div>
          ${suggestionChoices('systemArea', SYSTEM_AREAS.map(value => [value, value, '']), 'two-column')}
        </div>

        <div class="native-form-section">
          <div class="native-form-section-title">Your suggestion</div>
          <div class="native-field">
            <label class="native-field-label" for="suggestion-text">What would you like us to know? <span class="native-required">*</span></label>
            <textarea class="native-textarea" id="suggestion-text" name="suggestion" maxlength="3000" required placeholder="Describe the issue, idea, or feature request…"></textarea>
          </div>
        </div>

        <div class="native-form-section">
          <div class="native-form-section-title">Importance</div>
          ${suggestionChoices('importance', IMPORTANCE_OPTIONS.map(([value, title]) => [value, title, '']), 'two-column')}
        </div>
        ${formErrorBlock()}
        ${submitActions('Send Suggestion', '🗳️')}
      </form>`;
    openModal();
  }

  function formErrorBlock() {
    return '<div class="native-form-error" id="native-form-error" role="alert" aria-live="polite"></div>';
  }

  function submitActions(label, icon) {
    return `<div class="native-form-actions"><button class="native-submit-button" id="native-submit-button" type="submit"><span>${icon}</span><span>${htmlEscape(label)}</span></button></div>`;
  }

  function toggleDamageDetails(show) {
    const element = document.getElementById('native-damage-groups');
    if (element) element.classList.toggle('is-hidden', !show);
  }

  function checkedValues(form, name) {
    return Array.from(form.querySelectorAll(`input[name="${name}"]:checked`)).map(input => input.value);
  }

  function selectedValue(form, name) {
    return form.querySelector(`input[name="${name}"]:checked`)?.value || '';
  }

  function buildPayload(form, type) {
    if (type === 'signup') {
      return {
        formType: 'signup',
        sirenId: String(formState.siren?.id || ''),
        sirenName: String(formState.siren?.friendlyName || ''),
        testDate: formState.testDate,
      };
    }

    if (type === 'report') {
      const sirenDamage = checkedValues(form, 'sirenDamage');
      const siteDamage = checkedValues(form, 'siteDamage');
      const sirenOther = String(form.elements.sirenDamageOther?.value || '').trim();
      const siteOther = String(form.elements.siteDamageOther?.value || '').trim();
      if (sirenOther) sirenDamage.push(`Other: ${sirenOther}`);
      if (siteOther) siteDamage.push(`Other: ${siteOther}`);

      const damageOverall = selectedValue(form, 'damageOverall');
      if (damageOverall === 'Yes' && !sirenDamage.length && !siteDamage.length) {
        throw new Error('Select at least one siren or site issue, or describe it in an Other field.');
      }

      return {
        formType: 'report',
        sirenId: String(formState.siren?.id || ''),
        sirenName: String(formState.siren?.friendlyName || ''),
        observationDate: String(form.elements.observationDate?.value || ''),
        heardSiren: selectedValue(form, 'heardSiren'),
        damageOverall,
        sirenDamage,
        siteDamage,
      };
    }

    if (type === 'suggestion') {
      return {
        formType: 'suggestion',
        name: String(form.elements.name?.value || '').trim(),
        email: String(form.elements.email?.value || '').trim(),
        suggestionType: selectedValue(form, 'suggestionType'),
        systemArea: selectedValue(form, 'systemArea'),
        suggestion: String(form.elements.suggestion?.value || '').trim(),
        importance: selectedValue(form, 'importance'),
      };
    }

    throw new Error('Unknown form type.');
  }

  function formatSubmissionError(response, data) {
    const baseMessage = data?.error?.message || data?.error || `Submission failed with HTTP ${response.status}.`;
    const debug = data?.error?.debug;
    const lines = [String(baseMessage)];

    if (!debug || typeof debug !== 'object') {
      lines.push('', 'Debug notes:', `• HTTP status: ${response.status}`, '• No structured debug details were returned by the server.');
      return lines.join('\n');
    }

    lines.push('', 'Debug notes:');
    if (debug.requestId) lines.push(`• Request ID: ${debug.requestId}`);
    lines.push(`• HTTP status: ${debug.status || response.status}`);
    if (debug.stage) lines.push(`• Failure stage: ${debug.stage}`);
    if (debug.formType) lines.push(`• Form type: ${debug.formType}`);
    if (debug.destinationSheet) lines.push(`• Destination tab: ${debug.destinationSheet}`);
    if (debug.googleHttpStatus) lines.push(`• Google HTTP status: ${debug.googleHttpStatus}`);
    if (debug.googleStatus) lines.push(`• Google status: ${debug.googleStatus}`);
    if (debug.detail) lines.push(`• Detail: ${debug.detail}`);

    const missing = Array.isArray(debug.missingEnvironmentVariables)
      ? debug.missingEnvironmentVariables.filter(Boolean)
      : [];
    if (missing.length) lines.push(`• Missing Vercel variables: ${missing.join(', ')}`);

    const hints = Array.isArray(debug.hints) ? debug.hints.filter(Boolean) : [];
    for (const hint of hints) lines.push(`• Check: ${hint}`);
    return lines.join('\n');
  }

  function showFormError(message) {
    const error = document.getElementById('native-form-error');
    if (!error) return;
    error.textContent = message;
    error.classList.add('visible');
    error.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  function clearFormError() {
    const error = document.getElementById('native-form-error');
    if (!error) return;
    error.textContent = '';
    error.classList.remove('visible');
  }

  async function submitNativeForm(event) {
    event.preventDefault();
    const form = event.currentTarget;
    if (formState.submitting) return;
    clearFormError();

    if (form.dataset.formType === 'report') {
      if (!canCurrentUserReport(formState.siren)) {
        showFormError('The reporting window has closed or this report is already complete. Return to the map to refresh your assignment.');
        return;
      }
      if (!validateReportStep(form, 1, { showErrors: true })) {
        setReportStep(1);
        return;
      }
      if (!validateReportStep(form, 2, { showErrors: true })) {
        setReportStep(2);
        return;
      }
    }

    if (!form.checkValidity()) {
      form.reportValidity();
      return;
    }

    let payload;
    try {
      payload = buildPayload(form, form.dataset.formType);
    } catch (error) {
      showFormError(error.message || 'Please review the form before submitting.');
      return;
    }

    const button = document.getElementById('native-submit-button');
    const originalButtonHtml = button?.innerHTML || '';
    formState.submitting = true;
    if (button) {
      button.disabled = true;
      button.innerHTML = '<span>⏳</span><span>Submitting…</span>';
    }

    try {
      const response = await fetch(FORM_ENDPOINT, {
        method: 'POST',
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(payload),
      });

      let data = {};
      try { data = await response.json(); } catch { data = {}; }

      if (response.status === 401) {
        if (typeof expireLocalSession === 'function') expireLocalSession();
        throw new Error('Your login session expired. Please log in and submit again.');
      }
      if (!response.ok) {
        if(data.error?.code === 'TEST_CANCELED' && typeof setTestCancellationState === 'function') setTestCancellationState({ canceled:true, available:true });
        if(data.error?.code === 'TEST_STATUS_UNAVAILABLE' && typeof setTestCancellationState === 'function') setTestCancellationState(null);
        throw new Error(formatSubmissionError(response, data));
      }

      showFormSuccess(form.dataset.formType, data);
    } catch (error) {
      showFormError(error.message || 'The form could not be submitted. Please try again.');
      formState.submitting = false;
      if (button) {
        button.disabled = false;
        button.innerHTML = originalButtonHtml;
      }
    }
  }

  function showFormSuccess(type, data) {
    if (type === 'signup' && formState.siren) {
      const assignedId = String(formState.siren.id || '').trim();
      const email = profileEmail();
      const source = Array.isArray(window.allSirens) ? window.allSirens : (typeof allSirens !== 'undefined' ? allSirens : []);
      const localSiren = source.find(item => String(item.id || '').trim() === assignedId);
      if (localSiren) {
        localSiren.signUpNeeded = 'No';
        localSiren.currentSignup = email;
        localSiren.daysSinceSignup = 0;
        localSiren.lastSignUpDate = CertTestPeriod.displayDate(CertTestPeriod.centralDate(assignmentNow()));
        localSiren.reservedTestDate = data.testDate;
      }
      if (typeof markAssignmentPendingReport === 'function') markAssignmentPendingReport(assignedId, data.assignmentStatus);
      else if (typeof setAssignedReportMode === 'function') setAssignedReportMode(assignedId);
    }

    if (type === 'report') {
      if (typeof markAssignmentReportComplete === 'function') markAssignmentReportComplete(data.assignmentStatus);
    }

    const messages = {
      signup: ["You're Signed Up!", `Your siren is reserved for ${CertTestPeriod.displayDate(data.testDate)} at noon Central. Reporting opens when the test starts. Please submit your report that same day.`],
      report: ['Report Submitted', data.assignmentStatus?.canSignup
        ? 'Thank you for your report. You may now reserve a siren for the next test.'
        : data.assignmentStatus?.activeAssignment && data.assignmentStatus.activeAssignment.testAt > assignmentNow()
          ? 'Thank you for your report. Your upcoming test reservation remains in place.'
          : 'Thank you for your report. Signups for the next test open Wednesday at 12:05 PM Central.'],
      suggestion: ['Suggestion Sent', 'Thank you for helping improve the Frisco Outdoor Warning Siren Map.'],
    };
    const [title, message] = messages[type] || ['Submitted', 'Your response was received.'];
    document.getElementById('native-form-scroll').innerHTML = `
      <div class="native-form-inner">
        <div class="native-form-success">
          <div class="native-success-icon">✓</div>
          <h3>${title}</h3>
          <p>${message}</p>
          <button class="native-success-close" type="button" onclick="closeNativeForm({force:true})">Return to Map</button>
        </div>
      </div>`;
    formState.submitting = false;
    if(data.progress && typeof queueProfileCelebrations === 'function') queueProfileCelebrations(data.progress);
  }

  function showTransientFormError(message, title = 'Assignment required') {
    formState = { type: 'error', siren: null, submitting: false };
    setHeading('!', 'Siren assignment', title, 'Frisco CERT');
    document.getElementById('native-form-scroll').innerHTML = `
      <div class="native-form-inner">
        <div class="native-form-success">
          <div class="native-success-icon" style="background:#fff7ed;border-color:#fed7aa;color:#c2410c">!</div>
          <h3 style="color:#9a3412">${htmlEscape(title)}</h3>
          <p>${htmlEscape(message)}</p>
          <button class="native-success-close" type="button" onclick="closeNativeForm({force:true,refresh:false})">Return to Map</button>
        </div>
      </div>`;
    openModal();
  }

  function updateNativeFormViewport() {
    const modal = document.getElementById('native-form-modal');
    if (!modal) return;
    const viewport = window.visualViewport;
    const height = viewport ? viewport.height : window.innerHeight;
    const top = viewport ? viewport.offsetTop : 0;
    modal.style.setProperty('--native-form-height', `${Math.round(height)}px`);
    modal.style.setProperty('--native-form-top', `${Math.round(top)}px`);
  }

  window.openForm = openSignupForm;
  window.openSignupForm = openSignupForm;
  window.openReportForm = openReportForm;
  window.openSuggestionBox = openSuggestionBox;
  window.closeNativeForm = closeNativeForm;
  window.closeNativeFormFromBackdrop = closeNativeFormFromBackdrop;
  window.submitNativeForm = submitNativeForm;
  window.toggleDamageDetails = toggleDamageDetails;
  window.canCurrentUserReport = canCurrentUserReport;
  window.updateNativeFormViewport = updateNativeFormViewport;

  window.addEventListener('resize', updateNativeFormViewport);
  window.addEventListener('orientationchange', () => setTimeout(updateNativeFormViewport, 180));
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', updateNativeFormViewport);
    window.visualViewport.addEventListener('scroll', updateNativeFormViewport);
  }

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && document.getElementById('native-form-modal')?.classList.contains('open')) {
      closeNativeForm({ refresh: false });
    }
  });
})();
