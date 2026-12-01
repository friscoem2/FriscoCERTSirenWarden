const { SESSION_COOKIE_NAME, parseCookies, verifySessionToken, createSessionToken, makeSessionCookie } = require('../lib/session-token');
const { resolveSessionProfile, isLocalAdminSession } = require('../lib/admin-auth');
const { completeVolunteerOrientation } = require('../lib/profile-activity');

// The signed, HttpOnly session records each acknowledged lesson. G remains blank
// until all seven lessons are finished, including across refreshes and new logins.
module.exports = async function handler(req,res) {
  res.setHeader('Cache-Control','no-store');
  if(req.method !== 'POST') {
    res.setHeader('Allow','POST');
    return res.status(405).json({ error:{ message:'Method not allowed.' } });
  }
  try {
    const session = verifySessionToken(parseCookies(req.headers?.cookie || '')[SESSION_COOKIE_NAME]);
    if(!session) return res.status(401).json({ error:{ message:'Please sign in again to continue orientation.' } });
    const profile = await resolveSessionProfile(session);
    if(!profile) return res.status(403).json({ error:{ message:'Your volunteer profile is unavailable.' } });
    if(isLocalAdminSession(session) || profile.OrientationRequired === false) return res.status(200).json({ orientationRequired:false,progress:null });
    let body = req.body || {};
    if(typeof body === 'string') { try { body = JSON.parse(body); } catch { body = {}; } }
    if(req.headers?.['sec-fetch-site'] === 'cross-site') return res.status(403).json({ error:{ message:'Please continue orientation on this website.' } });
    const step = body?.step;
    const previous = Number.isInteger(session.orientationStep) ? session.orientationStep : 0;
    if(!Number.isInteger(step) || step < 1 || step > 7 || step > previous+1) {
      return res.status(409).json({ error:{ message:'Please complete each orientation step in order.' } });
    }
    let activity = {};
    if(step === 7) activity = await completeVolunteerOrientation(profile);
    const renewed = createSessionToken(profile.Username || session.sub, { orientationStep:Math.max(previous,step) });
    res.setHeader('Set-Cookie',makeSessionCookie(renewed.token));
    return res.status(200).json({ orientationRequired:step !== 7,orientationStep:Math.max(previous,step),expiresAt:renewed.expiresAt,...activity });
  } catch(error) {
    console.error('Orientation could not be saved:',error.message);
    return res.status(503).json({ error:{ message:'We could not save your progress. Please try again.' } });
  }
};
