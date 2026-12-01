const { SESSION_COOKIE_NAME, parseCookies, verifySessionToken } = require('../lib/session-token');
const { resolveSessionProfile, isAdminProfile } = require('../lib/admin-auth');
const { readTestCancellation, setTestCancellation } = require('../lib/scheduled-testing');

function sameOrigin(req) {
  if (req.headers?.['sec-fetch-site'] === 'cross-site') return false;
  const origin = req.headers?.origin;
  if (!origin) return true;
  try { return new URL(origin).host.toLowerCase() === String(req.headers?.host || '').toLowerCase(); }
  catch { return false; }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!['GET','POST'].includes(req.method)) {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ error:{ message:'Method not allowed.' } });
  }
  try {
    if (req.method === 'GET') {
      const status = await readTestCancellation();
      return res.status(200).json({ ...status, killed:status.canceled });
    }
    const cookies = parseCookies(req.headers?.cookie || '');
    const session = verifySessionToken(cookies[SESSION_COOKIE_NAME]);
    if (!session) return res.status(401).json({ error:{ message:'Please sign in as an administrator.' } });
    const profile = await resolveSessionProfile(session);
    if (!profile || !isAdminProfile(profile)) return res.status(403).json({ error:{ message:'Administrator access is required.' } });
    if(profile.OrientationRequired === true) return res.status(403).json({ error:{ code:'ORIENTATION_REQUIRED', message:'Please complete New Volunteer Orientation first.' } });
    if (!sameOrigin(req)) return res.status(403).json({ error:{ message:'This action must be performed from this website.' } });
    let body = req.body;
    if (typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
    if (typeof body?.canceled !== 'boolean') return res.status(400).json({ error:{ message:'Choose whether the scheduled test is canceled.' } });
    const cancellation = await setTestCancellation(body.canceled);
    return res.status(200).json({ ...cancellation, killed:cancellation.canceled });
  } catch {
    console.error('Scheduled test status could not be read or updated.');
    return res.status(503).json({ available:false, canceled:null, error:{ message:'The scheduled test setting could not be confirmed. Please try again.' } });
  }
};
