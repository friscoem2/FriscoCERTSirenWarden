const crypto = require('node:crypto');
const { fetchWholeSheetByGid, fetchSheetValues, getSheetTitleByGid } = require('./google-sheets');
const { writeRawRanges, appendRawProfileRow, batchSheetRequests } = require('./google-sheets-write');
const { rowsToObjects, buildPublicMemberProfile, fetchBadgeRules, invalidateMemberProfileCache } = require('./member-profile-store');

const PROFILE_GID = '2127532332';
const loginWrites = new Map();
const normalize = value => String(value || '').trim().toLowerCase();
const quote = title => "'" + String(title).replace(/'/g,"''") + "'";
const columnName = index => { let result = ''; for(let n=index+1;n>0;n=Math.floor((n-1)/26)) result=String.fromCharCode(65+(n-1)%26)+result; return result; };

function centralLoginTimestamp(instant = Date.now()) {
  return new Intl.DateTimeFormat('en-US',{ timeZone:'America/Chicago',year:'numeric',month:'numeric',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit' }).format(new Date(instant));
}
function profileFromRows(rows,username) {
  return rowsToObjects(rows).find(profile => normalize(profile.Username) === normalize(username)) || null;
}
function validateLoginColumns(rows) {
  const headers = (rows[0] || []).map(v => String(v || '').trim());
  if(headers[0] !== 'Username' || headers[6] !== 'First Login' || headers[7] !== 'Most Recent Login') {
    throw new Error('Profiles login columns do not match the configured layout.');
  }
  return headers;
}
function snapshot(raw,username,rules) {
  return buildPublicMemberProfile(raw || { Username:username,'Public Name':username },rules,{ includeLoginActivity:true });
}
async function freshSnapshot(username) {
  const [rows,rules] = await Promise.all([fetchWholeSheetByGid(PROFILE_GID),fetchBadgeRules()]);
  const raw = profileFromRows(rows,username);
  if(!raw) throw new Error('The volunteer profile is not available yet.');
  return snapshot(raw,username,rules);
}

async function profileTemplate(title,headers) {
  const values = await fetchSheetValues(quote(title)+'!I2:'+columnName(headers.length-1)+'30',{ valueRenderOption:'FORMULA' });
  const candidates = values.map((row,index) => ({ row,index,score:row.filter(v => typeof v === 'string' && v.startsWith('=')).length }));
  const template = candidates.filter(v => [5,6,7].every(i => String(v.row[i] || '').startsWith('='))).sort((a,b) => b.score-a.score)[0];
  if(!template) throw new Error('A standard profile formula row is required for new volunteers.');
  return { row:template.index+2,formulas:template.row };
}
function newProfileRequests(row,template,headers,rules) {
  const sheetId = Number(PROFILE_GID);
  const range = (r,start,end) => ({ sheetId,startRowIndex:r-1,endRowIndex:r,startColumnIndex:start,endColumnIndex:end });
  const requests = ['PASTE_FORMAT','PASTE_DATA_VALIDATION'].map(pasteType => ({ copyPaste:{
    source:range(template.row,0,headers.length),destination:range(row,0,headers.length),pasteType,
  } }));
  template.formulas.forEach((value,index) => {
    if(typeof value === 'string' && value.startsWith('=')) requests.push({ copyPaste:{
      source:range(template.row,index+8,index+9),destination:range(row,index+8,index+9),pasteType:'PASTE_FORMULA',
    } });
  });
  const set = (index,value) => requests.push({ updateCells:{ range:range(row,index,index+1),
    rows:[{ values:[{ userEnteredValue:typeof value === 'boolean' ? { boolValue:value } : typeof value === 'number' ? { numberValue:value } : String(value).startsWith('=') ? { formulaValue:value } : { stringValue:value } }] }],
    fields:'userEnteredValue',
  } });
  // Empty email addresses must not count the blank source rows as volunteer activity.
  const formulas = {
    'Current Assignment': '=IF(D'+row+'="","None",IFERROR(INDEX(\'Siren Locations\'!A:A,MATCH(D'+row+',\'Siren Locations\'!R:R,0)),"None"))',
    'Assignment Name': '=IFERROR(VLOOKUP(I'+row+',\'Siren Locations\'!A:B,2,FALSE),"None")',
    'Reports Submitted': '=IF(D'+row+'="",0,COUNTIF(\'Siren Reports\'!C:C,D'+row+'))',
    'Total Signups': '=IF(D'+row+'="",0,COUNTIF(\'Sign Ups\'!D:D,D'+row+'))',
    'Unique Sites': '=IF(D'+row+'="",0,IFERROR(COUNTUNIQUEIFS(\'Sign Ups\'!C:C,\'Sign Ups\'!D:D,D'+row+'),0))',
    'Neighborhood Watch': '=IF(D'+row+'="",0,MAX(ARRAYFORMULA(COUNTIFS(\'Sign Ups\'!D:D,TRIM(D'+row+'),\'Sign Ups\'!C:C,\'Sign Ups\'!C:C))))',
  };
  for(const [header,formula] of Object.entries(formulas)) {
    const index = headers.indexOf(header); if(index >= 8) set(index,formula);
  }
  for(const rule of rules) {
    const index = headers.indexOf(rule['Badge Name']);
    if(index < 8) continue;
    if(rule['Badge Name'] === 'CERT-ified Awesome') set(index,'=G'+row+'<>""');
    else if(!String(template.formulas[index-8] || '').startsWith('=')) {
      const tiered = ['Bronze','Silver','Gold','Diamond'].some(t => rule[t] !== '' && rule[t] != null && Number.isFinite(Number(rule[t])));
      set(index,tiered ? 0 : false);
    }
  }
  return requests;
}

async function recordLogin(profile,instant) {
  const username = String(profile.Username || '').trim();
  const [rows,rules,title] = await Promise.all([fetchWholeSheetByGid(PROFILE_GID),fetchBadgeRules(),getSheetTitleByGid(PROFILE_GID)]);
  const headers = validateLoginColumns(rows);
  const beforeRaw = profileFromRows(rows,username);
  const firstLogin = !String(beforeRaw?.['First Login'] || '').trim();
  const timestamp = centralLoginTimestamp(instant);
  let row = rows.findIndex((values,index) => index > 0 && normalize(values[0]) === normalize(username)) + 1;
  if(!beforeRaw) {
    const template = await profileTemplate(title,headers);
    const name = String(profile.FirstName || '').trim();
    row = await appendRawProfileRow(title,[username,profile['Public Name'] || name || username,profile.Avatar || '\u{1f9d1}\u200d\u{1f692}',profile.EmailAddress || profile.Email || '',profile['CERT Class of'] || '',false,'',timestamp]);
    const source = template.row >= row ? { ...template,row:template.row+1 } : template;
    await batchSheetRequests(newProfileRequests(row,source,headers,rules));
  } else {
    const data = [{ range:quote(title)+'!H'+row,values:[[timestamp]] }];
    await writeRawRanges(data);
    // Repair missing derived cells after an interrupted new-profile initialization.
    if(['Total Signups','Rank Name','Rank Emoji'].every(key => !String(beforeRaw[key] || '').trim())) {
      const template = await profileTemplate(title,headers);
      await batchSheetRequests(newProfileRequests(row,template,headers,rules));
    }
  }
  invalidateMemberProfileCache();
  return { orientationRequired:firstLogin,firstLogin,progress:null };
}

async function recordOrientationCompletion(profile,instant) {
  if(normalize(profile.Username) === 'admin') return { orientationRequired:false,progress:null };
  const username = String(profile.Username || '').trim();
  const [rows,rules,title] = await Promise.all([fetchWholeSheetByGid(PROFILE_GID),fetchBadgeRules(),getSheetTitleByGid(PROFILE_GID)]);
  const headers = validateLoginColumns(rows);
  const raw = profileFromRows(rows,username);
  if(!raw) throw new Error('Your profile could not be found. Please sign in again.');
  if(String(raw['First Login'] || '').trim()) return { orientationRequired:false,progress:null };
  const before = snapshot(raw,username,rules);
  const row = rows.findIndex((values,index) => index > 0 && normalize(values[0]) === normalize(username)) + 1;
  const data = [{ range:quote(title)+'!G'+row,values:[[centralLoginTimestamp(instant)]] }];
  const certificate = headers.indexOf('CERT-ified Awesome');
  if(certificate >= 8) data.push({ range:quote(title)+'!'+columnName(certificate)+row,values:[[true]] });
  await writeRawRanges(data);
  invalidateMemberProfileCache();
  const progress = await finishProfileAction({ id:crypto.randomUUID(),username,action:'login',before,firstLogin:true,expected:{ firstLogin:true } },username);
  return { orientationRequired:false,progress };
}

async function withProfileWrite(profile,operation) {
  const key = normalize(profile.Username);
  const previous = loginWrites.get(key) || Promise.resolve();
  const pending = previous.catch(() => {}).then(operation);
  loginWrites.set(key,pending);
  try { return await pending; }
  finally { if(loginWrites.get(key) === pending) loginWrites.delete(key); }
}

async function recordSuccessfulLogin(profile,instant = Date.now()) {
  if(normalize(profile.Username) === 'admin') return null;
  return withProfileWrite(profile,() => recordLogin(profile,instant));
}
async function completeVolunteerOrientation(profile,instant = Date.now()) {
  if(normalize(profile.Username) === 'admin') return { orientationRequired:false,progress:null };
  return withProfileWrite(profile,() => recordOrientationCompletion(profile,instant));
}

async function beginProfileAction(profile,action) {
  try {
    const before = await freshSnapshot(profile.Username);
    return { id:crypto.randomUUID(),username:profile.Username,action,before,
      expected:action === 'signup' ? { totalSignups:before.totalSignups+1 } : { reportsSubmitted:before.reportsSubmitted+1 } };
  } catch {
    return { id:crypto.randomUUID(),username:profile.Username,action,before:null,expected:{},status:'unavailable' };
  }
}
function expectedProfileReady(profile,expected = {}) {
  if(!profile) return false;
  return Object.entries(expected).every(([key,value]) => key === 'firstLogin' ? Boolean(profile.firstLogin) : Number(profile[key]) >= value);
}
async function finishProfileAction(transition,username) {
  let after = null;
  try { after = await freshSnapshot(username); } catch {}
  // A saved signup/report must never become a failed form merely because stats are delayed.
  return { ...transition,after,status:!transition.before ? 'unavailable' : expectedProfileReady(after,transition.expected) ? 'complete':'pending' };
}

module.exports = { PROFILE_GID,centralLoginTimestamp,profileFromRows,validateLoginColumns,newProfileRequests,
  recordSuccessfulLogin,completeVolunteerOrientation,beginProfileAction,finishProfileAction,expectedProfileReady };
