const { readCellByGid } = require('./google-sheets');
const { writeBooleanCellByGid } = require('./google-sheets-write');
const { isAdminProfile } = require('./admin-auth');

const CANCELLATION_GID = '224036219';
const CANCELLATION_CELL = 'B2';

async function readTestCancellation() {
  const value = String(await readCellByGid(CANCELLATION_GID, CANCELLATION_CELL)).trim().toUpperCase();
  if (!['TRUE','FALSE'].includes(value)) throw new Error('The scheduled test setting is unavailable.');
  return { canceled:value === 'TRUE', available:true };
}

async function readTestCancellationSafely() {
  try { return await readTestCancellation(); }
  catch { return { canceled:null, available:false }; }
}

async function setTestCancellation(canceled) {
  if (typeof canceled !== 'boolean') throw new Error('A boolean cancellation setting is required.');
  await writeBooleanCellByGid(CANCELLATION_GID, CANCELLATION_CELL, canceled);
  return { canceled, available:true };
}

async function allowScheduledTestAccess(profile, res) {
  if (profile?.OrientationRequired === true) {
    res.status(403).json({ error:{ code:'ORIENTATION_REQUIRED', message:'Please complete New Volunteer Orientation before using the app.' } });
    return false;
  }
  if (isAdminProfile(profile)) return true;
  const cancellation = await readTestCancellationSafely();
  if (!cancellation.available) {
    res.status(503).json({ error:{ code:'TEST_STATUS_UNAVAILABLE', message:'The scheduled test status could not be confirmed. Please try again shortly.' } });
    return false;
  }
  if (cancellation.canceled) {
    res.status(403).json({ error:{ code:'TEST_CANCELED', message:'The scheduled test has been canceled.' }, cancellation });
    return false;
  }
  return true;
}

module.exports = { CANCELLATION_GID, CANCELLATION_CELL, readTestCancellation, readTestCancellationSafely,
  setTestCancellation, allowScheduledTestAccess };
