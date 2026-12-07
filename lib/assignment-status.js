const { requireEnv, fetchWholeSheetByTitle } = require('./google-sheets');
const period = require('../assets/js/siren-schedule');
const { isAdminOnlySiren } = require('../assets/js/siren-access');

const clean = value => String(value ?? '').trim();
const lower = value => clean(value).toLowerCase();

function profileMatches(row, type, profile) {
  const email = lower(profile?.EmailAddress || profile?.Email || profile?.['Email Address']);
  const username = lower(profile?.Username);
  const recordedUsername = lower(row[type === 'signup' ? 4 : 9]);
  // New records include usernames. Shared family email addresses must not grant
  // one account ownership of another account's assignment or report.
  if(recordedUsername) return Boolean(username && recordedUsername === username);
  return Boolean(email && lower(row[type === 'signup' ? 3 : 2]) === email);
}

function sirenIdFromRow(row, type) {
  const direct = clean(row[type === 'signup' ? 5 : 10]);
  if (direct) return direct;
  return clean(row[type === 'signup' ? 2 : 3]).match(/(?:siren\s*#?\s*)?(\d+)/i)?.[1] || '';
}

function signupRecords(rows, now) {
  return rows.slice(1).map(row => {
    const signupAt = period.parseSheetTimestamp(row[0]);
    if (!signupAt || signupAt > now) return null;
    const testDate = period.testDateForSignup(signupAt);
    return {
      row, signupAt, id: sirenIdFromRow(row, 'signup'),
      friendlyName: clean(row[6] || row[2]), ...period.testWindow(testDate),
    };
  }).filter(record => record?.id).sort((a, b) => b.signupAt - a.signupAt);
}

function wasReported(signup, reportRows, profile, now) {
  return reportRows.slice(1).some(row => {
    const at = period.parseSheetTimestamp(row[0]);
    return at >= signup.testAt && at <= now && profileMatches(row, 'report', profile) &&
      sirenIdFromRow(row, 'report') === signup.id && period.parseDate(row[4]) === signup.testDate;
  });
}

function publicAssignment(record, reported = false) {
  if (!record) return null;
  const { id, friendlyName, signupAt, testDate, testAt, reportDeadlineAt } = record;
  return { id, friendlyName, signupAt, testDate, testAt, reportDeadlineAt, reportSubmitted: reported };
}

function buildAssignmentStatus(profile, data, now = Date.now()) {
  const schedule = period.schedule(now);
  const records = signupRecords(data.signupRows, now).filter(record => profileMatches(record.row, 'signup', profile));
  const currentSignup = records.find(record => record.testDate === schedule.signupTestDate);
  const report = records.find(record => now >= record.testAt && now < record.reportDeadlineAt && !wasReported(record, data.reportRows, profile, now));
  const active = report || currentSignup;
  const reportSubmitted = Boolean(active && wasReported(active, data.reportRows, profile, now));
  return {
    serverNow: now, schedule,
    activeAssignment: publicAssignment(active, reportSubmitted),
    reportAssignment: publicAssignment(report),
    reportDue: Boolean(report),
    reportAvailable: Boolean(report),
    hasTestPeriodSignup: Boolean(currentSignup),
    assignmentLockRequired: Boolean(currentSignup || report),
    canSignup: schedule.signupOpen && !currentSignup && !report,
    currentWeekReportSubmitted: Boolean(currentSignup && wasReported(currentSignup, data.reportRows, profile, now)),
    latestSignupAt: records[0]?.signupAt || 0,
  };
}

async function loadAssignmentData() {
  const [sirenRows, signupRows, reportRows] = await Promise.all([
    fetchWholeSheetByTitle(requireEnv('SIREN_SHEET_NAME')),
    fetchWholeSheetByTitle(clean(process.env.SIGNUPS_SHEET_NAME || 'Sign Ups')),
    fetchWholeSheetByTitle(clean(process.env.SIREN_REPORTS_SHEET_NAME || 'Siren Reports')),
  ]);
  return { sirenRows, signupRows, reportRows };
}

async function getAssignmentStatus(profile) {
  const data = await loadAssignmentData();
  return buildAssignmentStatus(profile, data);
}

function buildSirenAvailability(sirenRows, signupRows, now = Date.now(), { viewerIsAdmin = false,includeAssignees = false,reportRows = [] } = {}) {
  const schedule = period.schedule(now);
  const records = signupRecords(signupRows, now);
  const availability = {};
  const values = sirenRows.map((source, index) => {
    if (!index) return source;
    const row = [...source];
    const id = clean(row[0]);
    const adminOnly = isAdminOnlySiren(id);
    const latest = records.find(record => record.id === id);
    const reserved = records.find(record => record.id === id && record.testDate === schedule.signupTestDate);
    // Permanent restrictions take priority over the weekly reservation reset.
    row[8] = reserved || (adminOnly && !viewerIsAdmin) ? 'No' : 'Yes';
    row[17] = reserved ? clean(reserved.row[3]) : '';
    if (latest) {
      const date = period.centralDate(latest.signupAt);
      row[9] = Math.max(0, Math.round((Date.parse(period.centralDate(now)) - Date.parse(date)) / 86400000));
      row[10] = period.displayDate(date);
    }
    availability[id] = { testDate: reserved?.testDate || '', lastSignupAt: latest?.signupAt || 0, adminOnly };
    if(includeAssignees) {
      const seen = new Set();
      availability[id].assignees = records.filter(record => {
        if(record.id !== id) return false;
        const identity = { Username:record.row[4],EmailAddress:record.row[3] };
        const pending = now >= record.testAt && now < record.reportDeadlineAt && !wasReported(record,reportRows,identity,now);
        const key = [lower(record.row[4] || record.row[3]),record.testDate].join('|');
        if((record.testDate !== schedule.signupTestDate && !pending) || seen.has(key)) return false;
        seen.add(key);
        return true;
      }).map(record => ({ username:clean(record.row[4]),name:clean(record.row[1]),email:clean(record.row[3]),
        testDate:record.testDate,reportPending:now >= record.testAt && !wasReported(record,reportRows,{ Username:record.row[4],EmailAddress:record.row[3] },now) }));
    }
    return row;
  });
  return { values, availability, schedule, serverNow: now };
}

module.exports = {
  getAssignmentStatus, loadAssignmentData, buildAssignmentStatus, buildSirenAvailability,
  parseSheetTimestamp: period.parseSheetTimestamp,
};
