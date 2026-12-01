const { verifyBetterImpactCredentials } = require('../lib/better-impact-auth');
const { ADMIN_USERNAME, localAdminProfile, resolveSessionProfile, isAdminProfile, checkLocalAdminPassword, checkAdminLoginLimit } = require('../lib/admin-auth');
const { readTestCancellationSafely } = require('../lib/scheduled-testing');
const { createSessionToken, makeSessionCookie } = require('../lib/session-token');
const { recordSuccessfulLogin } = require('../lib/profile-activity');

function getBody(req) {
  if (!req.body) return {};
  if (typeof req.body === 'object') return req.body;
  try { return JSON.parse(req.body) || {}; } catch { return {}; }
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed.' });
  }

  const { username: rawUsername, password: rawPassword } = getBody(req);
  const username = String(rawUsername || '').trim();
  const password = String(rawPassword || '');

  if (!username || !password) {
    return res.status(400).json({ error: 'Username and password are required.' });
  }

  if (username.length > 200 || password.length > 500) {
    return res.status(400).json({ error: 'Invalid login request.' });
  }

  try {
    let profile;
    let authProvider;
    let activity = null;
    if (username.toLowerCase() === ADMIN_USERNAME.toLowerCase()) {
      if (!process.env.ADMIN_PASSWORD) return res.status(503).json({ error:'Administrator sign in has not been configured yet.' });
      const limit = checkAdminLoginLimit(req);
      if (!limit.allowed) {
        res.setHeader('Retry-After', String(limit.retryAfter));
        return res.status(429).json({ error:'Too many administrator sign in attempts. Please try again in 15 minutes.' });
      }
      if (!checkLocalAdminPassword(password)) return res.status(401).json({ error:'Incorrect username or password.' });
      profile = localAdminProfile();
      authProvider = 'local-admin';
    } else {
      const result = await verifyBetterImpactCredentials(username, password);
      if (result.status >= 400) throw new Error(`Better Impact login returned HTTP ${result.status}.`);
      if (!result.authenticated) return res.status(401).json({ error:'Incorrect username or password.' });
      profile = await resolveSessionProfile({ sub:username });
      if (!profile) profile = { Username:username,'Public Name':username,Admin:'FALSE',EmailAddress:'' };
      activity = await recordSuccessfulLogin(profile);
    }

    const canonicalUsername = profile.Username || username;
    const session = createSessionToken(canonicalUsername, { authProvider, orientationStep:0 });
    res.setHeader('Set-Cookie', makeSessionCookie(session.token));

    return res.status(200).json({
      authenticated: true,
      username: canonicalUsername,
      expiresAt: session.expiresAt,
      profile,
      progress: null,
      orientationRequired: activity?.orientationRequired === true,
      orientationStep:0,
      isAdmin: isAdminProfile(profile),
      cancellation: await readTestCancellationSafely(),
    });
  } catch (error) {
    console.error('Login failed without credential details:', error.message);
    return res.status(502).json({
      error: 'The login service could not complete the request. Please try again.',
    });
  }
};
