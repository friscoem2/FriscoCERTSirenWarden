const { resolveSessionProfile, isAdminProfile } = require('../lib/admin-auth');
const { readTestCancellationSafely } = require('../lib/scheduled-testing');
const {
  SESSION_COOKIE_NAME,
  parseCookies,
  verifySessionToken,
  clearSessionCookie,
} = require('../lib/session-token');

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  try {
    const cookies = parseCookies(req.headers.cookie || '');
    const payload = verifySessionToken(cookies[SESSION_COOKIE_NAME]);
    if (!payload) {
      res.setHeader('Set-Cookie', clearSessionCookie());
      return res.status(401).json({ authenticated: false });
    }

    const profile = await resolveSessionProfile(payload);
    if (!profile) {
      res.setHeader('Set-Cookie', clearSessionCookie());
      return res.status(403).json({ authenticated: false });
    }

    return res.status(200).json({
      authenticated: true,
      username: profile.Username || payload.sub,
      expiresAt: payload.exp * 1000,
      profile,
      isAdmin: isAdminProfile(profile),
      orientationRequired: profile.OrientationRequired === true,
      orientationStep: Number.isInteger(payload.orientationStep) ? payload.orientationStep : 0,
      cancellation: await readTestCancellationSafely(),
    });
  } catch (error) {
    console.error('Session check failed:', error.message);
    return res.status(500).json({ authenticated: false });
  }
};
