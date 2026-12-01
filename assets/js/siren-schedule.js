/* Shared by the browser and server so test periods always use Central time. */
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CertTestPeriod = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  const DAY_MS = 86400000;
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  });
  function centralWallTime(instant) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(instant)).map(part => [part.type, part.value]));
    return Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  }
  function centralInstant(wallTime) {
    let instant = wallTime;
    for (let i = 0; i < 3; i++) instant += wallTime - centralWallTime(instant);
    return instant;
  }
  function isoDate(wallTime) { return new Date(wallTime).toISOString().slice(0, 10); }
  function parseDate(value) {
    const raw = String(value || '').trim();
    const iso = raw.match(/^(\d{4})-(\d{2})-(\d{2})(?:$|T)/);
    const us = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:$|[ ,])/);
    if (!iso && !us) return '';
    const [year, month, day] = iso ? [+iso[1], +iso[2], +iso[3]] : [+us[3], +us[1], +us[2]];
    const wall = Date.UTC(year, month - 1, day);
    const date = new Date(wall);
    return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? isoDate(wall) : '';
  }
  function parseSheetTimestamp(value) {
    const raw = String(value || '').trim();
    if (!raw) return 0;
    const match = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})(?:,?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*([AP]M))?$/i);
    if (match) {
      if (!parseDate(`${match[1]}/${match[2]}/${match[3]}`)) return 0;
      let hour = +match[4] || 0;
      if (match[7]) hour = hour % 12 + (match[7].toUpperCase() === 'PM' ? 12 : 0);
      return centralInstant(Date.UTC(+match[3], +match[1] - 1, +match[2], hour, +match[5] || 0, +match[6] || 0));
    }
    return /(?:Z|[+-]\d{2}:\d{2})$/i.test(raw) ? Date.parse(raw) || 0 : 0;
  }
  function testWindow(testDate) {
    const date = parseDate(testDate);
    if (!date) throw new Error('A valid test date is required.');
    const wall = Date.parse(date + 'T00:00:00Z');
    if (new Date(wall).getUTCDay() !== 3) throw new Error('A siren test must be on Wednesday.');
    return {
      testDate: date,
      testAt: centralInstant(wall + 12 * 3600000),
      reportDeadlineAt: centralInstant(wall + 7 * DAY_MS + (12 * 60 + 5) * 60000),
    };
  }
  function schedule(now = Date.now()) {
    const wall = centralWallTime(now);
    const day = Math.floor(wall / DAY_MS) * DAY_MS;
    const wednesday = day - ((new Date(day).getUTCDay() - 3 + 7) % 7) * DAY_MS;
    const noon = wednesday + 12 * 3600000;
    const rollover = noon + 5 * 60000;
    const signupWednesday = wall < rollover ? wednesday : wednesday + 7 * DAY_MS;
    const upcomingWednesday = wall < noon ? wednesday : wednesday + 7 * DAY_MS;
    return {
      signupTestDate: isoDate(signupWednesday),
      signupOpen: !(wall >= noon && wall < rollover),
      nextTestAt: centralInstant(upcomingWednesday + 12 * 3600000),
      nextChangeAt: centralInstant(wall < noon ? noon : wall < rollover ? rollover : upcomingWednesday + 12 * 3600000),
    };
  }
  function testDateForSignup(at) { return centralDate(schedule(at).nextTestAt); }
  function centralDate(instant = Date.now()) { return isoDate(centralWallTime(instant)); }
  function displayDate(date) {
    const valid = parseDate(date);
    if (!valid) return '';
    const [year, month, day] = valid.split('-').map(Number);
    return `${month}/${day}/${year}`;
  }
  return { schedule, testWindow, testDateForSignup, parseSheetTimestamp, parseDate, centralDate, displayDate };
});
