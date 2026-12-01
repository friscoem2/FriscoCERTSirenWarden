const {
  SESSION_COOKIE_NAME,
  parseCookies,
  verifySessionToken,
  clearSessionCookie,
} = require('../lib/session-token');
const {
  getPublicMemberProfileByUsername,
  getPublicMemberProfileById,
  getLeaderboardProfiles,
  buildPublicMemberProfile,
} = require('../lib/member-profile-store');
const { resolveSessionProfile, isLocalAdminSession } = require('../lib/admin-auth');
const { saveProfileAvatar } = require('../lib/profile-avatar');
const avatars = require('../assets/js/profile-avatars');
const { allowScheduledTestAccess } = require('../lib/scheduled-testing');

function queryValue(req, name) {
  const value = req.query?.[name];
  return Array.isArray(value) ? value[0] : value;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');

  if (!['GET','PATCH'].includes(req.method)) {
    res.setHeader('Allow', 'GET, PATCH');
    return res.status(405).json({ error: { message: 'Method not allowed.' } });
  }

  try {
    const cookies = parseCookies(req.headers.cookie || '');
    const session = verifySessionToken(cookies[SESSION_COOKIE_NAME]);
    if (!session) {
      res.setHeader('Set-Cookie', clearSessionCookie());
      return res.status(401).json({ error: { message: 'Your session has expired. Please log in again.' } });
    }

    const currentProfile = await resolveSessionProfile(session);
    if (!currentProfile) return res.status(403).json({ error:{ message:'No CERT profile is configured for this login.' } });
    if (!await allowScheduledTestAccess(currentProfile, res)) return;
    if(req.method === 'PATCH'){
      if(isLocalAdminSession(session)) return res.status(403).json({ error:{ message:'Use your personal CERT account to choose a profile emoji.' } });
      const origin = req.headers?.origin;
      const host = req.headers?.host;
      let foreignOrigin = false;
      if(origin) { try { foreignOrigin = !host || new URL(origin).host.toLowerCase() !== String(host).toLowerCase(); } catch { foreignOrigin = true; } }
      if(req.headers?.['sec-fetch-site'] === 'cross-site' || foreignOrigin) return res.status(403).json({ error:{ message:'Please update your profile from this website.' } });
      let body = req.body;
      if(typeof body === 'string') { try { body = JSON.parse(body); } catch { body = null; } }
      if(!body || Array.isArray(body) || Object.keys(body).length !== 1 || !avatars.isAllowed(body.avatar) || queryValue(req,'id') || queryValue(req,'view')){
        return res.status(400).json({ error:{ message:'Choose an emoji from the profile picker.' } });
      }
      const avatar = await saveProfileAvatar(session.sub,body.avatar);
      return res.status(200).json({ avatar });
    }
    const view = String(queryValue(req, 'view') || '').trim().toLowerCase();
    if (view === 'leaderboard') {
      const profiles = await getLeaderboardProfiles();
      return res.status(200).json({ profiles });
    }

    const publicId = String(queryValue(req, 'id') || '').trim();
    const fresh = ['1', 'true', 'yes'].includes(
      String(queryValue(req, 'fresh') || '').trim().toLowerCase()
    );
    const profile = !publicId && isLocalAdminSession(session)
      ? buildPublicMemberProfile(currentProfile, [])
      : publicId
      ? await getPublicMemberProfileById(publicId)
      : await getPublicMemberProfileByUsername(session.sub, { forceRefresh: fresh, includeLoginActivity:true });

    if (!profile) {
      return res.status(404).json({ error: { message: 'This member profile could not be found.' } });
    }

    return res.status(200).json({ profile });
  } catch (error) {
    console.error('Member profile request failed:', error.message);
    return res.status(500).json({ error: { message: req.method === 'PATCH' ? 'Your profile emoji could not be saved. Please try again.' : 'Profile information could not be loaded.' } });
  }
};
