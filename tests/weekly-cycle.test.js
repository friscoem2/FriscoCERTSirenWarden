const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');
const period = require('../assets/js/siren-schedule');
const access = require('../assets/js/siren-access');
const { isAdminProfile } = require('../lib/admin-auth');
const assignments = require('../lib/assignment-status');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');
const at = value => Date.parse(value);
const member = { Username: 'VolunteerA', EmailAddress: 'member@example.test', FirstName: 'Test', LastName: 'Volunteer' };
const other = { Username: 'VolunteerB', EmailAddress: 'other@example.test' };
const signup = (timestamp = '11/30/2026, 5:00:00 PM', siren = '1', user = member) =>
  [timestamp, 'Test Volunteer', `${siren} - Main Street`, user.EmailAddress, user.Username, siren, 'Main Street'];
const report = (date = '12/2/2026', timestamp = '12/2/2026, 12:01:00 PM', siren = '1', user = member) =>
  [timestamp, 'Test Volunteer', user.EmailAddress, `${siren} - Main Street`, date, 'Yes', 'No', '', '', user.Username, siren, 'Main Street'];
function fixture(signups = [signup()], reports = []) {
  const siren = Array(23).fill('');
  Object.assign(siren, { 0:'1', 1:'Main Street', 2:'1 - Main Street', 3:'33.1', 4:'-96.8', 5:'Active',
    8:'No', 9:'-2', 10:'12/2/2026', 17:member.EmailAddress });
  const second = [...siren]; second[0] = '2';
  return { sirenRows: [['ID'], siren, second], signupRows: [['Timestamp'], ...signups], reportRows: [['Timestamp'], ...reports] };
}
const status = (time, data = fixture(), user = member) => assignments.buildAssignmentStatus(user, data, at(time));

test('Central schedule changes precisely at noon and 12:05 PM in winter and summer', () => {
  for (const [date, hour] of [['2026-12-02', '18'], ['2026-07-08', '17']]) {
    const noon = at(`${date}T${hour}:00:00Z`);
    assert.equal(period.schedule(noon - 1).signupOpen, true);
    assert.equal(period.schedule(noon).signupOpen, false);
    assert.equal(period.schedule(noon + 299999).signupTestDate, date);
    assert.equal(period.schedule(noon + 300000).signupOpen, true);
    assert.notEqual(period.schedule(noon + 300000).signupTestDate, date);
  }
});

test('report deadlines honor Central daylight saving changes instead of a fixed UTC offset', () => {
  const spring = period.testWindow('2026-03-04');
  assert.equal(spring.testAt, at('2026-03-04T18:00:00Z'));
  assert.equal(spring.reportDeadlineAt, at('2026-03-11T17:05:00Z'));
  const fall = period.testWindow('2026-10-28');
  assert.equal(fall.testAt, at('2026-10-28T17:00:00Z'));
  assert.equal(fall.reportDeadlineAt, at('2026-11-04T18:05:00Z'));
});

test('sheet timestamps are interpreted in Central time and invalid calendar dates are rejected', () => {
  assert.equal(period.parseSheetTimestamp('11/30/2026, 5:15:00 PM'), at('2026-11-30T23:15:00Z'));
  assert.equal(period.parseSheetTimestamp('7/6/2026, 11:30:00 AM'), at('2026-07-06T16:30:00Z'));
  assert.equal(period.parseDate('2026-02-30'), '');
  assert.equal(period.parseDate('12/2/2026'), '2026-12-02');
  assert.throws(() => period.testWindow('2026-12-03'), /Wednesday/);
});

test('scheduling is unchanged when the server or browser is in another timezone', () => {
  const script = "const p=require('./assets/js/siren-schedule'); process.stdout.write(JSON.stringify([p.schedule(Date.parse('2026-12-02T18:05:00Z')),p.testWindow('2026-03-04')]));";
  const values = ['UTC', 'Asia/Tokyo', 'America/Los_Angeles'].map(TZ =>
    execFileSync(process.execPath, ['-e', script], { cwd:root, env:{ ...process.env, TZ }, encoding:'utf8' }));
  assert.equal(values[0], values[1]);
  assert.equal(values[1], values[2]);
});

test('upcoming assignment blocks another signup and cannot be reported before the noon test', () => {
  const before = status('2026-12-02T17:59:59Z');
  assert.equal(before.hasTestPeriodSignup, true);
  assert.equal(before.canSignup, false);
  assert.equal(before.reportAvailable, false);
  assert.equal(before.activeAssignment.testDate, '2026-12-02');
  const noon = status('2026-12-02T18:00:00Z');
  assert.equal(noon.reportAvailable, true);
  assert.equal(noon.reportDue, true);
});

test('pending report keeps the user focused after signup rollover, until submission or next Wednesday 12:05', () => {
  assert.equal(status('2026-12-02T18:05:00Z').canSignup, false);
  assert.equal(status('2026-12-09T18:04:59Z').reportDue, true);
  const expired = status('2026-12-09T18:05:00Z');
  assert.equal(expired.reportDue, false);
  assert.equal(expired.assignmentLockRequired, false);
  assert.equal(expired.canSignup, true);
  const staleProfile = { ...member, 'Current Assignment':'Siren #1' };
  assert.equal(status('2026-12-09T18:05:00Z', fixture([], []), staleProfile).canSignup, true);
});

test('a report frees the volunteer for the next period but never permits a second signup for the same test', () => {
  const data = fixture([signup()], [report()]);
  const beforeRollover = status('2026-12-02T18:04:59Z', data);
  assert.equal(beforeRollover.reportDue, false);
  assert.equal(beforeRollover.hasTestPeriodSignup, true);
  assert.equal(beforeRollover.canSignup, false);
  const nextPeriod = status('2026-12-02T18:05:00Z', data);
  assert.equal(nextPeriod.canSignup, true);
});

test('reports match the volunteer, siren and exact test date', () => {
  for (const wrong of [report('11/25/2026'), report('12/2/2026', undefined, '2'), report('12/2/2026', undefined, '1', other)]) {
    assert.equal(status('2026-12-03T18:00:00Z', fixture([signup()], [wrong])).reportDue, true);
  }
  assert.equal(status('2026-12-03T18:00:00Z', fixture([signup()], [report()]), { ...member, Username:'volunteera', EmailAddress:'MEMBER@EXAMPLE.TEST' }).reportDue, false);
});

test('an existing signup for the newly opened test is retained at 12:05', () => {
  const data = fixture([signup('12/2/2026, 12:03:00 PM')]);
  const result = status('2026-12-02T18:05:00Z', data);
  assert.equal(result.activeAssignment.testDate, '2026-12-09');
  assert.equal(result.hasTestPeriodSignup, true);
  assert.equal(result.canSignup, false);
});

test('siren availability ignores stale sheet formulas and resets reservations by test period', () => {
  const data = fixture();
  const before = assignments.buildSirenAvailability(data.sirenRows, data.signupRows, at('2026-12-02T18:04:59Z'));
  assert.equal(before.values[1][8], 'No');
  assert.equal(before.values[2][8], 'Yes');
  const after = assignments.buildSirenAvailability(data.sirenRows, data.signupRows, at('2026-12-02T18:05:00Z'));
  assert.equal(after.values[1][8], 'Yes');
  assert.equal(after.values[1][17], '');
  assert.equal(data.sirenRows[1][8], 'No');
  const booked = fixture([signup(), signup('12/2/2026, 12:05:00 PM', '1', other)]);
  const reserved = assignments.buildSirenAvailability(booked.sirenRows, booked.signupRows, at('2026-12-02T18:06:00Z'));
  assert.equal(reserved.values[1][8], 'No');
  assert.equal(reserved.values[1][17], other.EmailAddress);
});

function restrictedFixture(signups = []) {
  const data = fixture(signups);
  const restricted = [...data.sirenRows[1]];
  restricted[0] = '27';
  restricted[8] = 'Yes'; // Even an incorrect sheet flag cannot open Siren 27.
  restricted[17] = '';
  data.sirenRows.push(restricted);
  return data;
}

test('Siren 27 stays unavailable to volunteers before, during and after weekly rollover', () => {
  const data = restrictedFixture([signup('11/30/2026, 5:00:00 PM', '27', other)]);
  for(const time of ['2026-12-02T17:59:59Z','2026-12-02T18:00:00Z','2026-12-02T18:04:59Z','2026-12-02T18:05:00Z','2026-12-09T18:05:00Z']) {
    const normal = assignments.buildSirenAvailability(data.sirenRows, data.signupRows, at(time));
    assert.equal(normal.values.find(row => row[0] === '27')[8], 'No');
    assert.equal(normal.availability['27'].adminOnly, true);
  }
  const admin = assignments.buildSirenAvailability(data.sirenRows, data.signupRows, at('2026-12-02T18:05:00Z'), { viewerIsAdmin:true });
  assert.equal(admin.values.find(row => row[0] === '27')[8], 'Yes');
  assert.equal(data.sirenRows[3][8], 'Yes');
});

test('administrator permission never overrides an existing Siren 27 reservation', () => {
  const data = restrictedFixture([signup('12/2/2026, 12:05:00 PM', '27', other)]);
  const availability = assignments.buildSirenAvailability(data.sirenRows, data.signupRows, at('2026-12-02T18:06:00Z'), { viewerIsAdmin:true });
  assert.equal(availability.values.find(row => row[0] === '27')[8], 'No');
  assert.equal(availability.availability['27'].testDate, '2026-12-09');
});

test('last signup displays the actual submission date and never negative ages for a scheduled test', () => {
  const data = fixture();
  const result = assignments.buildSirenAvailability(data.sirenRows, data.signupRows, at('2026-11-30T23:01:00Z'));
  assert.equal(result.values[1][9], 0);
  assert.equal(result.values[1][10], '11/30/2026');
});

function fakeDate(clock) {
  return class extends Date {
    constructor(...args) { super(...(args.length ? args : [clock.now])); }
    static now() { return clock.now; }
  };
}
function formsApi(time, data, user = member) {
  const clock = { now:at(time) };
  const writes = [];
  const deps = {
    '../lib/session-token': { SESSION_COOKIE_NAME:'session', parseCookies:() => ({}), verifySessionToken:() => ({ sub:member.Username }) },
    '../lib/admin-auth': { resolveSessionProfile:async () => user, isLocalAdminSession:() => false, isAdminProfile },
    '../lib/scheduled-testing': { allowScheduledTestAccess:async () => true },
    '../lib/google-sheets': {},
    '../lib/profile-activity': { beginProfileAction:async () => null, finishProfileAction:async () => null },
    '../lib/google-sheets-write': {
      isWriteConfigurationPresent:() => true,
      appendSheetRow:async (sheet, row) => {
        writes.push({ sheet, row });
        data[sheet === 'Sign Ups' ? 'signupRows' : 'reportRows'].push(row);
        return { updatedRows:1 };
      },
    },
    '../lib/assignment-status': { ...assignments, loadAssignmentData:async () => structuredClone(data) },
    '../assets/js/siren-schedule':period,
    '../assets/js/siren-access':access,
    crypto:require('node:crypto'),
  };
  const sandbox = { module:{ exports:{} }, require:name => {
    assert.ok(name in deps, `Unexpected dependency ${name}`); return deps[name];
  }, Date:fakeDate(clock), process:{ env:{ SIREN_SHEET_NAME:'Siren Locations' } }, console:{ error() {} } };
  vm.runInNewContext(read('api/forms.js'), sandbox);
  return { writes, clock, async submit(body) {
    const res = { headers:{}, setHeader(name, value) { this.headers[name] = value; }, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
    await sandbox.module.exports({ method:'POST', headers:{}, body }, res);
    return res;
  } };
}

test('server rejects early and wrong-date reports even when requests bypass the disabled button', async () => {
  const early = formsApi('2026-12-02T17:59:59Z', fixture());
  const denied = await early.submit({ formType:'report', sirenId:'1', observationDate:'2026-12-02', heardSiren:'Yes', damageOverall:'No' });
  assert.equal(denied.code, 403);
  assert.match(denied.body.error.message, /opens at noon Central/);
  assert.equal(early.writes.length, 0);
  const wrongDate = formsApi('2026-12-02T18:01:00Z', fixture());
  assert.equal((await wrongDate.submit({ formType:'report', sirenId:'1', observationDate:'2026-11-25', heardSiren:'Yes', damageOverall:'No' })).code, 400);
  assert.equal(wrongDate.writes.length, 0);
});

test('server blocks a duplicate same-period signup and a stale form crossing the weekly reset', async () => {
  const app = formsApi('2026-11-30T23:00:00Z', fixture([]));
  const body = { formType:'signup', sirenId:'1', testDate:'2026-12-02' };
  assert.equal((await app.submit(body)).code, 201);
  assert.equal((await app.submit({ ...body, sirenId:'2' })).code, 409);
  assert.equal(app.writes.length, 1);
  const stale = formsApi('2026-12-02T18:05:00Z', fixture([]));
  const denied = await stale.submit(body);
  assert.equal(denied.code, 409);
  assert.match(denied.body.error.message, /period changed/);
  assert.equal(stale.writes.length, 0);
});

test('direct Siren 27 signup requests reject volunteers and ignore forged browser admin flags', async () => {
  for(const user of [member, { ...member, Username:'Admin', Admin:'FALSE' }]) {
    const app = formsApi('2026-12-02T18:06:00Z', restrictedFixture(), user);
    const result = await app.submit({ formType:'signup', sirenId:'27', testDate:'2026-12-09', isAdmin:true, Admin:'TRUE', viewerIsAdmin:true, adminOnly:false });
    assert.equal(result.code, 403);
    assert.match(result.body.error.message, /reserved for administrators/);
    assert.equal(app.writes.length, 0);
    assert.equal((await app.submit({ formType:'signup', sirenId:'2' })).code, 201);
  }
});

test('verified personal admins may reserve Siren 27 and still obey duplicate and test time checks', async () => {
  const admin = { ...member, Admin:'TRUE' };
  const app = formsApi('2026-12-02T18:06:00Z', restrictedFixture(), admin);
  assert.equal((await app.submit({ formType:'signup', sirenId:'27', testDate:'2026-12-09' })).code, 201);
  assert.equal(app.writes[0].row[5], '27');
  assert.equal(app.writes[0].row[4], member.Username);
  const occupied = formsApi('2026-12-02T18:06:00Z', restrictedFixture([signup('12/2/2026, 12:05:00 PM','27',other)]), admin);
  assert.equal((await occupied.submit({ formType:'signup', sirenId:'27' })).code, 409);
  assert.equal(occupied.writes.length, 0);
  const noon = formsApi('2026-12-02T18:01:00Z', restrictedFixture(), admin);
  assert.equal((await noon.submit({ formType:'signup', sirenId:'27' })).code, 409);
  assert.equal(noon.writes.length, 0);
});

test('report may be filed for its original test while the same siren is reserved by someone else for next week', async () => {
  const data = fixture([signup(), signup('12/2/2026, 12:05:00 PM', '1', other)]);
  const app = formsApi('2026-12-09T18:04:59Z', data);
  const accepted = await app.submit({ formType:'report', sirenId:'1', observationDate:'2026-12-02', heardSiren:'Yes', damageOverall:'No' });
  assert.equal(accepted.code, 201);
  assert.equal(app.writes[0].row[4], '12/2/2026');
  assert.equal(app.writes[0].row[9], member.Username);
  assert.equal(accepted.body.assignmentStatus.canSignup, false); // The next period opens one second later.
});

test('expired reports cannot be submitted and missing reports stop blocking new signups at the deadline', async () => {
  const app = formsApi('2026-12-09T18:05:00Z', fixture());
  const denied = await app.submit({ formType:'report', sirenId:'1', observationDate:'2026-12-02', heardSiren:'Yes', damageOverall:'No' });
  assert.equal(denied.code, 403);
  assert.equal(app.writes.length, 0);
  const accepted = await app.submit({ formType:'signup', sirenId:'2', testDate:'2026-12-16' });
  assert.equal(accepted.code, 201);
  assert.equal(accepted.body.assignmentStatus.activeAssignment.testDate, '2026-12-16');
});

function browser(time, data = fixture()) {
  const clock = { now:at(time) };
  const elements = new Map();
  const element = id => {
    if (!elements.has(id)) {
      const classes = new Set();
      elements.set(id, { hidden:false, value:'', textContent:'', innerHTML:'', style:{ setProperty() {} },
        classList:{ add:val => classes.add(val), remove:val => classes.delete(val), contains:val => classes.has(val), toggle(val, on) { if (on) classes.add(val); else classes.delete(val); } },
        setAttribute() {}, querySelector:() => null, addEventListener() {}, scrollIntoView() {}, scrollTo() {}, focus() {},
      });
    }
    return elements.get(id);
  };
  const ctx = vm.createContext({ Date:fakeDate(clock), CertTestPeriod:period, CertSirenAccess:access, currentUserProfile:member,
    innerHeight:800, addEventListener() {}, requestAnimationFrame:fn => fn(), setTimeout() {},
    document:{ hidden:false, getElementById:element, querySelector:() => null, querySelectorAll:() => [], addEventListener() {}, documentElement:{ style:{ setProperty() {} } }, body:{ style:{} } },
    urgencyLabel:() => null, driveImgSrc:() => '', sirenColor:() => '#6b7280', allSirens:[],
  });
  ctx.window = ctx;
  vm.runInContext(read('assets/js/00-config-state-filters.js'), ctx);
  vm.runInContext(read('assets/js/03-popups-reports-location.js'), ctx);
  vm.runInContext(read('assets/js/10-native-forms.js'), ctx);
  const siren = { id:'1', friendlyName:'Main Street', lat:33.1, lng:-96.8, status:'Active', currentSignup:member.EmailAddress,
    daysSinceSignup:-2, lastSignUpDate:'12/2/2026', reservedTestDate:'2026-12-02' };
  ctx.allSirens.push(siren);
  ctx.setAssignmentServerStatus(assignments.buildAssignmentStatus(member, data, clock.now));
  return { ctx, clock, element, siren };
}

test('browser greys out report button before noon and activates it at noon without reloading', () => {
  const app = browser('2026-12-02T17:59:59Z');
  const early = app.ctx.buildPopup(app.siren, '#6b7280');
  assert.match(early, /popup-btn-report" disabled/);
  assert.doesNotMatch(early, /-2 days ago/);
  assert.doesNotMatch(early, /Last Sign Up/);
  assert.match(early,/Reporting opens in 00:00:01/);
  const monday = browser('2026-11-30T23:01:00Z');
  assert.match(monday.ctx.buildPopup(monday.siren, '#6b7280'), /Reporting opens in 42:59:00/);
  app.ctx.openReportForm('1');
  assert.match(app.element('native-form-scroll').innerHTML, /Reporting opens at noon Central/);
  app.clock.now = at('2026-12-02T18:00:00Z');
  const open = app.ctx.buildPopup(app.siren, '#6b7280');
  assert.match(open, /popup-btn-report" onclick=/);
  app.ctx.updateReportReminder();
  assert.equal(app.element('report-reminder').hidden, false);
  assert.match(app.element('report-reminder-text').textContent, /by the end of today \(Central\)/);
  assert.doesNotMatch(app.element('report-reminder-text').textContent, /12:05|Dec 9/);
});

test('report opened the following Wednesday uses the assigned test date, not the new Wednesday date', () => {
  const app = browser('2026-12-09T18:01:00Z');
  app.ctx.openReportForm('1');
  assert.match(app.element('native-form-scroll').innerHTML, /name="observationDate" type="hidden" value="2026-12-02"/);
});

test('a pending report becomes late at midnight Central in winter and summer, without closing reporting', () => {
  for (const [before, after, data] of [
    ['2026-12-03T05:59:59Z', '2026-12-03T06:00:00Z', fixture()],
    ['2026-07-09T04:59:59Z', '2026-07-09T05:00:00Z', fixture([signup('7/6/2026, 5:00:00 PM')])],
  ]) {
    const app = browser(before, data);
    assert.equal(app.ctx.currentTestPeriodState().reportLate, false);
    assert.equal(app.element('freshness-report-status').textContent, 'Report due today');
    app.clock.now = at(after);
    app.ctx.syncTestPeriodUi();
    const state = app.ctx.currentTestPeriodState();
    assert.equal(state.reportLate, true);
    assert.equal(state.reportDue, true);
    assert.equal(state.canSignup, false);
    assert.equal(app.element('freshness-report-status').hidden, false);
    assert.equal(app.element('freshness-report-status').textContent, 'Report overdue. Still welcome!');
    assert.match(app.element('report-reminder-text').textContent, /late reports are still welcome/);
    assert.doesNotMatch(app.ctx.buildPopup(app.siren, '#6b7280'), /popup-btn-report" disabled/);
    app.ctx.openReportForm('1');
    assert.match(app.element('native-form-scroll').innerHTML, /Thanks for catching up! Your report is late and still welcome/);
    app.ctx.markAssignmentReportComplete();
    assert.equal(app.ctx.currentTestPeriodState().reportLate, false);
    assert.equal(app.element('freshness-report-status').hidden, true);
    assert.equal(app.element('report-reminder').hidden, true);
  }
});

test('the next test countdown remains visible alongside the report status and clears after expiration', () => {
  const app = browser('2026-12-03T18:00:00Z');
  let tick;
  app.ctx.freshnessInterval = null;
  app.ctx.clearInterval = () => {};
  app.ctx.setInterval = callback => { tick = callback; return 1; };
  vm.runInContext(read('assets/js/05-weather-countdown.js'), app.ctx);
  app.ctx.startFreshnessTimer();
  assert.equal(app.element('freshness-label').textContent, 'Next test in 6d 0h 0m');
  assert.equal(app.element('freshness-report-status').textContent, 'Report overdue. Still welcome!');
  assert.equal(app.element('freshness-dot').style.background, '#f59e0b');
  app.clock.now = at('2026-12-09T18:05:00Z');
  tick();
  assert.match(app.element('freshness-label').textContent, /^Next test in /);
  assert.equal(app.element('freshness-report-status').hidden, true);
  assert.equal(app.element('freshness-report-status').textContent, '');
});

test('an overdue report is still accepted by the server on a later day', async () => {
  const app = formsApi('2026-12-04T18:00:00Z', fixture());
  const result = await app.submit({ formType:'report', sirenId:'1', observationDate:'2026-12-02', heardSiren:'Yes', damageOverall:'No' });
  assert.equal(result.code, 201);
  assert.equal(app.writes.length, 1);
  assert.equal(app.writes[0].row[4], '12/2/2026');
  assert.equal(result.body.assignmentStatus.reportDue, false);
});

test('open browser releases expired assignment and removes report reminder at Wednesday 12:05', () => {
  const app = browser('2026-12-09T18:04:59Z');
  let refreshes = 0; app.ctx.softRefresh = () => { refreshes++; };
  app.ctx.syncTestPeriodUi();
  assert.equal(app.ctx.currentAssignedSirenId(), '1');
  app.clock.now += 1000;
  app.ctx.syncTestPeriodUi();
  assert.equal(app.ctx.currentAssignedSirenId(), null);
  assert.equal(app.ctx.currentTestPeriodState().canSignup, true);
  assert.equal(app.element('report-reminder').hidden, true);
  assert.equal(app.ctx.isSirenAvailableForSignup(app.siren), true);
  assert.equal(refreshes, 1);
});

test('Siren 27 never becomes available in an open volunteer browser at rollover or with missing metadata', () => {
  const app = browser('2026-12-02T18:04:59Z', restrictedFixture());
  const siren = { ...app.siren, id:'27', signUpNeeded:'Yes', currentSignup:'', reservedTestDate:'' };
  assert.equal(app.ctx.isSirenAvailableForSignup(siren), false);
  app.clock.now += 1000;
  assert.equal(app.ctx.isSirenAvailableForSignup(siren), false);
  delete siren.reservedTestDate;
  assert.equal(app.ctx.isSirenAvailableForSignup(siren), false);
  const popup = app.ctx.buildPopup(siren, '#6b7280');
  assert.match(popup, /Occupied · Admin access only/);
  assert.doesNotMatch(popup, /Volunteer for This Siren|Assigned:.*\*\*\*/);
  app.ctx.openForm('27');
  assert.match(app.element('native-form-scroll').innerHTML, /reserved for administrators/);
  app.ctx.currentUserIsAdmin = true;
  assert.equal(app.ctx.isSirenAvailableForSignup(siren), true);
  siren.reservedTestDate = '2026-12-09';
  assert.equal(app.ctx.isSirenAvailableForSignup(siren), false);
});

test('the shared restriction recognizes numeric and padded IDs without affecting neighboring sirens', () => {
  for(const id of [27,'27',' 27 ','027']) assert.equal(access.isAdminOnlySiren(id), true);
  for(const id of [null,'',26,28,'127','27a']) assert.equal(access.isAdminOnlySiren(id), false);
});

test('siren API returns availability and assignment status from the same weekly snapshot', async () => {
  const now = at('2026-12-02T18:05:00Z');
  const data = fixture();
  const deps = {
    '../lib/session-token':{ SESSION_COOKIE_NAME:'session', parseCookies:() => ({}), verifySessionToken:() => ({ sub:member.Username }) },
    '../lib/google-sheets':{},
    '../lib/admin-auth':{ resolveSessionProfile:async () => member,isAdminProfile:() => false },
    '../lib/scheduled-testing':{ allowScheduledTestAccess:async () => true },
    '../lib/assignment-status':{ ...assignments, loadAssignmentData:async () => data },
  };
  const ctx = { module:{ exports:{} }, require:name => deps[name], Date:fakeDate({ now }), console:{ error() {} } };
  vm.runInNewContext(read('api/data.js'), ctx);
  const res = { setHeader() {}, status(code) { this.code = code; return this; }, json(value) { this.body = value; return this; } };
  await ctx.module.exports({ method:'GET', headers:{}, query:{ resource:'sirens' } }, res);
  assert.equal(res.code, 200);
  assert.equal(res.body.values[1][8], 'Yes');
  assert.equal(res.body.assignmentStatus.reportDue, true);
  assert.equal(res.body.assignmentStatus.canSignup, false);
  assert.equal(res.body.serverNow, res.body.assignmentStatus.serverNow);
  assert.equal(res.body.schedule.signupTestDate, '2026-12-09');
});

test('all browser scripts compile together in their actual HTML order', () => {
  const files = [...read('index.html').matchAll(/<script src="(assets\/js\/[^\"]+)"/g)].map(match => match[1]);
  assert.ok(files.indexOf('assets/js/siren-schedule.js') < files.indexOf('assets/js/00-config-state-filters.js'));
  assert.ok(files.indexOf('assets/js/siren-access.js') < files.indexOf('assets/js/00-config-state-filters.js'));
  new vm.Script(files.map(read).join('\n;\n'));
});

test('signup appends the server siren Column L snapshot in H, preserving A through G and ignoring client values', async () => {
  for(const [source,expected] of [['21',21],['0',0],['46,357',46357],[' 18 ',18],['4.5',4.5]]){
    const data = fixture([]);
    data.sirenRows[1][11] = source;
    const app = formsApi('2026-11-30T23:00:00Z',data);
    const result = await app.submit({ formType:'signup',sirenId:'1',testDate:'2026-12-02',daysSinceLastReport:9999 });
    assert.equal(result.code,201);
    const saved = app.writes[0].row;
    assert.deepEqual(Array.from(saved).slice(1,7),['Test Volunteer','1 - Main Street',member.EmailAddress,member.Username,'1','Main Street']);
    assert.equal(saved.length,8);
    assert.equal(saved[7],expected);
    data.sirenRows[1][11] = '0';
    assert.equal(saved[7],expected); // Later reports or formula changes cannot change the saved literal.
  }
});

test('a missing or erroneous report gap stays unknown instead of being recorded as zero days',async () => {
  for(const source of ['',undefined,'N/A','#N/A','#ERROR!']){
    const data=fixture([]); data.sirenRows[1][11]=source;
    const app=formsApi('2026-11-30T23:00:00Z',data);
    assert.equal((await app.submit({ formType:'signup',sirenId:'1' })).code,201);
    assert.equal(app.writes[0].row[7],'');
  }
});

test('Wednesday rollover keeps the old report with its volunteer and gives the new assignee only next week', async () => {
  const data = fixture([signup(),signup('12/2/2026, 12:05:00 PM','1',other)]);
  const oldStatus = status('2026-12-02T18:06:00Z',data,member);
  const newStatus = status('2026-12-02T18:06:00Z',data,other);
  assert.equal(oldStatus.reportAssignment.testDate,'2026-12-02');
  assert.equal(newStatus.activeAssignment.testDate,'2026-12-09');
  assert.equal(newStatus.reportAvailable,false);
  assert.equal(newStatus.reportAssignment,null);
  const api = formsApi('2026-12-02T18:06:00Z',data,other);
  const denied = await api.submit({ formType:'report',sirenId:'1',observationDate:'2026-12-02',heardSiren:'Yes',damageOverall:'No' });
  assert.equal(denied.code,403);
  assert.equal(api.writes.length,0);
  assert.equal(status('2026-12-09T17:59:59Z',data,other).reportAvailable,false);
  assert.equal(status('2026-12-09T18:00:00Z',data,other).reportAssignment.testDate,'2026-12-09');
});
test('separate usernames sharing an email cannot report or complete each other assignments', async () => {
  const sharedEmail = { ...other,EmailAddress:member.EmailAddress };
  const data = fixture([signup(),signup('12/2/2026, 12:05:00 PM','1',sharedEmail)]);
  assert.equal(status('2026-12-02T18:06:00Z',data,sharedEmail).reportAvailable,false);
  const wrongReport = fixture([signup()],[report('12/2/2026',undefined,'1',sharedEmail)]);
  assert.equal(status('2026-12-02T18:06:00Z',wrongReport,member).reportDue,true);
  const api = formsApi('2026-12-02T18:06:00Z',data,sharedEmail);
  assert.equal((await api.submit({ formType:'report',sirenId:'1',observationDate:'2026-12-02',heardSiren:'Yes',damageOverall:'No' })).code,403);
  const legacy = signup(); legacy[4] = '';
  assert.equal(status('2026-12-02T18:01:00Z',fixture([legacy]),member).reportAvailable,true);
});
test('admin availability includes named current and pending report assignees without exposing that metadata to volunteers', () => {
  const data = fixture([signup(),signup('12/2/2026, 12:05:00 PM','1',other)]);
  const now = at('2026-12-02T18:06:00Z');
  const normal = assignments.buildSirenAvailability(data.sirenRows,data.signupRows,now);
  assert.equal(normal.availability['1'].assignees,undefined);
  const admin = assignments.buildSirenAvailability(data.sirenRows,data.signupRows,now,{ includeAssignees:true,reportRows:data.reportRows });
  assert.deepEqual(admin.availability['1'].assignees.map(p => [p.username,p.testDate,p.reportPending]),[
    ['VolunteerB','2026-12-09',false],['VolunteerA','2026-12-02',true],
  ]);
});
test('personal and shared admins keep every marker visible even with their own assignment', () => {
  for(const Username of ['Admin','VolunteerA']){
    const app = browser('2026-12-02T17:59:59Z');
    app.ctx.currentUserProfile = { Username };
    app.ctx.currentUserIsAdmin = true;
    app.ctx.syncAssignedReportMode([]);
    assert.equal(app.ctx.shouldShowSirenMarker('1','assigned'),true);
    assert.equal(app.ctx.shouldShowSirenMarker('2','assigned'),true);
    assert.equal(app.ctx.shouldShowSirenMarker('3','active'),true);
    app.ctx.currentUserIsAdmin = false;
    assert.equal(app.ctx.shouldShowSirenMarker('2','assigned'),false);
  }
});
test('popup dates are consistent, status is in the header, and countdown ticks without recreating the popup', () => {
  const app = browser('2026-12-02T17:59:58Z');
  app.siren.lastTested = 'November 25, 2026 at 12PM';
  const html = app.ctx.buildPopup(app.siren,'green');
  assert.match(html,/Nov 25, 2026 · Noon Central/);
  assert.match(html,/Dec 2, 2026 · Noon Central/);
  assert.match(html,/popup-heading-row[^]*Siren #1[^]*popup-badge[^]*Active/);
  assert.doesNotMatch(html,/>System<|>Status<|Last Sign Up|Reporting opens at noon Central on your assigned test date/);
  const button = { dataset:{ reportCountdown:String(at('2026-12-02T18:00:00Z')) } };
  app.ctx.document.querySelectorAll = selector => selector === '[data-report-countdown]' ? [button] : [];
  app.ctx.syncReportCountdowns(); assert.equal(button.textContent,'Reporting opens in 00:00:02');
  app.clock.now += 1000;
  app.ctx.syncReportCountdowns(); assert.equal(button.textContent,'Reporting opens in 00:00:01');
  assert.equal(app.ctx.reportCountdown(at('2026-12-02T18:00:00Z'),at('2026-12-02T18:01:00Z')),'00:00:00');
});


test('siren API supplies assignee identities only after verifying an administrator role',async () => {
  for(const isAdmin of [false,true]){
    const now=at('2026-12-02T18:06:00Z'),data=restrictedFixture([signup(),signup('12/2/2026, 12:05:00 PM','1',other)]);
    const deps={
      '../lib/session-token':{ SESSION_COOKIE_NAME:'session',parseCookies:() => ({}),verifySessionToken:() => ({ sub:member.Username }) },
      '../lib/google-sheets':{},
      '../lib/admin-auth':{ resolveSessionProfile:async () => member,isAdminProfile:() => isAdmin },
      '../lib/scheduled-testing':{ allowScheduledTestAccess:async () => true },
      '../lib/assignment-status':{ ...assignments,loadAssignmentData:async () => data },
    };
    const ctx={ module:{ exports:{} },require:name => deps[name],Date:fakeDate({ now }),console:{ error(){} } };
    vm.runInNewContext(read('api/data.js'),ctx);
    const res={ setHeader(){},status(code){ this.code=code; return this; },json(body){ this.body=body; return this; } };
    await ctx.module.exports({ method:'GET',headers:{},query:{ resource:'sirens' } },res);
    assert.equal(res.code,200);
    assert.equal(Boolean(res.body.availability['1'].assignees),isAdmin);
    assert.equal(res.body.values.find(row => row[0] === '27')[8], isAdmin ? 'Yes' : 'No');
    assert.equal(res.body.availability['27'].adminOnly, true);
    if(isAdmin) assert.equal(res.body.availability['1'].assignees[0].username,other.Username);
  }
});
