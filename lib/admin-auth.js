const crypto = require('node:crypto');
const { findProfileByUsername } = require('./profile-store');
const { findMemberProfileByUsername } = require('./member-profile-store');

const ADMIN_USERNAME = 'Admin';
const attempts = new Map();
const WINDOW_MS = 15 * 60 * 1000;

function isAdminProfile(profile) {
  return ['true', 'yes', 'y', '1'].includes(String(profile?.Admin ?? '').trim().toLowerCase());
}

function localAdminProfile() {
  return { Username: ADMIN_USERNAME, FirstName: 'Administrator', LastName: '', EmailAddress: '',
    Admin: 'TRUE', 'Public Name': 'Administrator', Avatar: 'A', 'Rank Name': 'Admin', AuthProvider: 'local-admin' };
}

function isLocalAdminSession(session) {
  return session?.sub === ADMIN_USERNAME && session.authProvider === 'local-admin';
}

async function resolveSessionProfile(session) {
  if (!session?.sub) return null;
  if (isLocalAdminSession(session)) return process.env.ADMIN_PASSWORD ? localAdminProfile() : null;
  let profile = await findProfileByUsername(session.sub);
  // Admin permissions come from the server's Profiles sheet, not browser data.
  let admin = false;
  let orientationRequired = true;
  try {
    const membership = await findMemberProfileByUsername(session.sub, { forceRefresh:true });
    admin = isAdminProfile(membership);
    orientationRequired = !String(membership?.['First Login'] || '').trim();
    if(!profile && membership) profile = { ...membership,EmailAddress:membership.Email || '' };
  } catch {
    console.error('Admin permissions could not be confirmed.');
  }
  return profile ? { ...profile, Admin: admin ? 'TRUE' : 'FALSE', OrientationRequired:orientationRequired } : null;
}

function checkLocalAdminPassword(password) {
  const configured = process.env.ADMIN_PASSWORD;
  if (!configured) throw new Error('ADMIN_PASSWORD is not configured.');
  const hash = value => crypto.createHash('sha256').update(String(value)).digest();
  return crypto.timingSafeEqual(hash(password), hash(configured));
}


function checkAdminLoginLimit(req) {
  const now = Date.now();
  const forwarded = process.env.VERCEL === '1' ? req.headers?.['x-vercel-forwarded-for'] || req.headers?.['x-forwarded-for'] : '';
  const ip = String(forwarded || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const key = crypto.createHash('sha256').update(ip).digest('hex');
  for (const [client, state] of attempts) if (state.resetAt <= now) attempts.delete(client);
  let state = attempts.get(key);
  if (!state) {
    if (attempts.size >= 10000) return { allowed:false, retryAfter:60 };
    state = { count:0, resetAt:now + WINDOW_MS };
    attempts.set(key, state);
  }
  if (state.count >= 10) return { allowed:false, retryAfter:Math.ceil((state.resetAt - now) / 1000) };
  state.count++;
  return { allowed:true };
}

module.exports = { ADMIN_USERNAME, isAdminProfile, localAdminProfile, isLocalAdminSession,
  resolveSessionProfile, checkLocalAdminPassword, checkAdminLoginLimit };
