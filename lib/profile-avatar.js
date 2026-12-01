const { fetchWholeSheetByGid,getSheetTitleByGid } = require('./google-sheets');
const { writeRawRanges } = require('./google-sheets-write');
const { invalidateMemberProfileCache } = require('./member-profile-store');
const avatars = require('../assets/js/profile-avatars');

const PROFILE_GID = '2127532332';
const normalize = value => String(value ?? '').trim().toLowerCase();

async function saveProfileAvatar(username,avatar){
  if(!avatars.isAllowed(avatar)) throw new Error('Choose an emoji from the profile picker.');
  const rows = await fetchWholeSheetByGid(PROFILE_GID);
  const headers = (rows[0] || []).map(value => String(value || '').trim());
  if(headers[0] !== 'Username' || headers[2] !== 'Avatar') throw new Error('The Profiles avatar column could not be confirmed.');
  const matches = rows.map((row,index) => index > 0 && normalize(row[0]) === normalize(username) ? index+1 : 0).filter(Boolean);
  if(!normalize(username) || matches.length !== 1) throw new Error('A unique volunteer profile could not be found.');
  const title = await getSheetTitleByGid(PROFILE_GID);
  const range = "'" + String(title).replace(/'/g,"''") + "'!C" + matches[0];
  const result = await writeRawRanges([{ range,values:[[avatar]] }]);
  // The writer asks Google to echo RAW values. Confirm the single edited cell.
  if(result.totalUpdatedCells !== 1 || result.responses?.[0]?.updatedData?.values?.[0]?.[0] !== avatar) {
    invalidateMemberProfileCache();
    throw new Error('The saved profile emoji could not be confirmed.');
  }
  invalidateMemberProfileCache();
  return avatar;
}
module.exports = { saveProfileAvatar };
