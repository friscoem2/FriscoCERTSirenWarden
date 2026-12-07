function esc(s){ return String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;'); }
function inlineArg(s){ return esc(s).replace(/\\/g,'\\\\').replace(/'/g,"\\'").replace(/[\r\n]+/g,' '); }

function maskEmail(email){
  if(!email || email.length < 5) return '***';
  return email.slice(0, 4) + '***' + email[email.length - 1];
}

function activityDateLabel(value, days){
  const date = CertTestPeriod.parseDate(value);
  if (!date) return 'No activity recorded';
  if (date > CertTestPeriod.centralDate(assignmentNow())) return `Scheduled for ${CertTestPeriod.displayDate(date)}`;
  const age = Math.max(0, Number(days) || 0);
  return `${age === 0 ? 'Today' : `${age} ${age === 1 ? 'day' : 'days'} ago`} (${CertTestPeriod.displayDate(date)})`;
}

function conciseTestDate(value){
  let date = CertTestPeriod.parseDate(value);
  if(!date){
    const parts = String(value || '').match(/^([A-Za-z]+)\s+(\d{1,2}),?\s+(\d{4})/);
    const month = parts ? ['jan','feb','mar','apr','may','jun','jul','aug','sep','oct','nov','dec'].indexOf(parts[1].slice(0,3).toLowerCase())+1 : 0;
    if(month) date = CertTestPeriod.parseDate(parts[3]+'-'+String(month).padStart(2,'0')+'-'+parts[2].padStart(2,'0'));
  }
  if(!date) return 'Not recorded';
  return new Intl.DateTimeFormat('en-US',{ timeZone:'America/Chicago',month:'short',day:'numeric',year:'numeric' }).format(new Date(date+'T18:00:00Z'))+' · Noon Central';
}

function reportCountdown(testAt,now = assignmentNow()){
  const seconds = Math.max(0,Math.ceil((Number(testAt)-now)/1000));
  return [Math.floor(seconds/3600),Math.floor(seconds/60)%60,seconds%60].map(n => String(n).padStart(2,'0')).join(':');
}

function syncReportCountdowns(){
  document.querySelectorAll('[data-report-countdown]').forEach(button => {
    button.textContent = 'Reporting opens in '+reportCountdown(button.dataset.reportCountdown);
  });
}

function buildPopup(siren, color){
  const sLow   = (siren.status||'').toLowerCase();
  const assignedId = typeof currentAssignedSirenId === 'function' ? currentAssignedSirenId() : '';
  const isMyAssignment = Boolean(assignedId && String(siren.id) === String(assignedId))
    || (typeof canCurrentUserReport === 'function' && canCurrentUserReport(siren));
  const periodState = currentTestPeriodState();
  const adminOnly = isAdminOnlySiren(siren);
  const needsSU= isSirenAvailableForSignup(siren) && !isMyAssignment;
  const ul     = urgencyLabel(siren);
  const mapsUrl= `https://www.google.com/maps?q=${siren.lat},${siren.lng}`;
  const imgSrc = driveImgSrc(siren.imageUrl,'w400');
  const imgSrcFull = driveImgSrc(siren.imageUrl,'w1200');

  let badgeCls='badge-online';
  if(sLow==='canceled')      badgeCls='badge-canceled';
  if(sLow==='not scheduled') badgeCls='badge-notscheduled';

  const photoHtml = imgSrc
    ? `<div class="popup-photo-col">
         <img class="popup-photo-thumb"
              src="${imgSrc}"
              alt="Siren ${esc(siren.id)}"
              onclick="openLightbox('${imgSrcFull}','Siren #${esc(siren.id)}: ${esc(siren.friendlyName)}')"
              onerror="this.parentElement.innerHTML='<div class=\\'popup-photo-placeholder\\'><span>📷</span>No Photo</div>'">
         <div class="popup-photo-hint">Tap to enlarge</div>
       </div>`
    : `<div class="popup-photo-col">
         <div class="popup-photo-placeholder"><span>📷</span>No Photo</div>
       </div>`;

  let h=`
  <div style="display:flex;flex-direction:column;height:100%;min-height:0;">
    <div class="popup-header">
      <div class="popup-heading-row"><div class="popup-siren-id">Siren #${esc(siren.id)}</div><span class="popup-badge ${badgeCls}">${esc(siren.status)}</span></div>
      <div class="popup-title">${esc(siren.friendlyName)}</div>
    </div>
    <div class="popup-body">
      <div class="popup-inner">
        <div class="popup-info">
          <div class="popup-row"><span class="popup-label">Last Tested</span><span class="popup-value">${esc(conciseTestDate(siren.lastTested))}</span></div>
          <div class="popup-row"><span class="popup-label">Next Test</span><span class="popup-value">${esc(conciseTestDate(CertTestPeriod.centralDate(periodState.schedule.nextTestAt)))}</span></div>
          <div class="popup-row"><span class="popup-label">Coordinates</span><span class="popup-value">${Number(siren.lat).toFixed(5)}, ${Number(siren.lng).toFixed(5)}</span></div>
        </div>
        ${photoHtml}
      </div>
      <hr class="popup-divider">`;

  if(adminOnly){
    h+='<div class="popup-report-note">Siren 27 is reserved for administrators. Volunteer signup is unavailable.</div>';
  }
  if(adminOnly && !window.currentUserIsAdmin && !isMyAssignment){
    h+='<div class="assigned-chip"><span>Occupied · Admin access only</span></div>';
  } else if(needsSU && ul){
    h+=`<div class="popup-section-title">Volunteer Status</div>
        <div class="volunteer-urgency" style="background:${ul.bg};color:${ul.color};">
          <div class="urgency-dot" style="background:${ul.color};"></div>
          <span>${ul.text}</span>
        </div>
        <div class="popup-row"><span class="popup-label">Sign-up</span><span class="popup-value">${esc(activityDateLabel(siren.lastSignUpDate, siren.daysSinceSignup))}</span></div>
        <div class="popup-row"><span class="popup-label">Last Visit</span><span class="popup-value">${esc(activityDateLabel(siren.lastVisitDate, siren.daysSinceVisit))}</span></div>`;
  } else {
    const masked = maskEmail(siren.currentSignup);
    const reportName = inlineArg(siren.friendlyName);
    h+=`<div class="assigned-chip">✅ <span>${isMyAssignment ? 'Your Assignment' : `Assigned: <strong>${esc(masked)}</strong>`}</span></div>
        ${isMyAssignment ? '' : `<div class="popup-row"><span class="popup-label">Last Sign Up</span><span class="popup-value">${esc(activityDateLabel(siren.lastSignUpDate, siren.daysSinceSignup))}</span></div>`}`;
    if(isMyAssignment){
      const assignment = periodState.activeAssignment;
      const reportReady = typeof canCurrentUserReport === 'function' && canCurrentUserReport(siren);
      h+=`<div class="popup-row"><span class="popup-label">Your Test</span><span class="popup-value">${esc(conciseTestDate(assignment?.testDate))}</span></div>`;
      const countingDown = !reportReady && !assignment?.reportSubmitted && assignment?.testAt > periodState.now;
      h+=`<button ${countingDown ? `data-report-countdown="${Number(assignment.testAt)}"` : ''} class="popup-btn popup-btn-report" ${reportReady ? `onclick="openReportForm('${inlineArg(siren.id)}','${reportName}')"` : 'disabled aria-disabled="true"'}>${reportReady ? 'Report on This Siren' : countingDown ? 'Reporting opens in '+reportCountdown(assignment.testAt) : assignment?.reportSubmitted ? 'Report received' : 'Reporting unavailable'}</button>`;
      if(assignment?.reportSubmitted) h+=`<div class="popup-report-note">The next signup period opens Wednesday at 12:05 PM Central.</div>`;
    } else {
      h+=`<div class="popup-report-note">🔒 Reporting is available to the assigned volunteer.</div>`;
    }
  }
  if(window.currentUserIsAdmin && siren.assignees?.length){
    h+='<hr class="popup-divider"><div class="popup-section-title">Assigned volunteers</div>';
    for(const person of siren.assignees){
      h+=`<div class="popup-admin-assignee"><strong>${esc(person.name || person.username || person.email)}</strong><span>${esc(person.username)}${person.email ? ' · '+esc(person.email) : ''}</span><span>${esc(conciseTestDate(person.testDate))}${person.reportPending ? ' · Report due' : ''}</span></div>`;
    }
  }
  if(siren.description && siren.description!=='N/A'){
    h+=`<hr class="popup-divider"><div class="info-box"><div class="info-box-label">📍 Location Notes</div>${esc(siren.description)}</div>`;
  }
  if(siren.instructions && siren.instructions!=='N/A'){
    h+=`<div class="info-box"><div class="info-box-label">🚗 Parking / Access</div>${esc(siren.instructions)}</div>`;
  }

  h+=`</div><div class="popup-footer"><a href="${mapsUrl}" target="_blank" class="popup-btn popup-btn-maps">📍 Open in Google Maps</a>`;

  if(needsSU){
    const sn=inlineArg(siren.friendlyName);
    h+=`<button class="popup-btn popup-btn-green" ${periodState.canSignup ? `onclick="openForm('${inlineArg(siren.id)}','${sn}')"` : 'disabled aria-disabled="true"'}>Volunteer for This Siren</button>`;
    if(!periodState.schedule.signupOpen) h+=`<div class="popup-report-note">Signups for the next test open Wednesday at 12:05 PM Central.</div>`;
  }

  h+=`</div></div>`;
  return h;
}

/* =====================================================
   NATIVE REPORT FORM
   Session-based report authorization and UI now live in
   10-native-forms.js. The legacy email gate was removed.
   ===================================================== */

/* =====================================================
   PHOTO LIGHTBOX
   ===================================================== */
function openLightbox(src, caption){
  document.getElementById('lightbox-img').src = src;
  document.getElementById('lightbox-caption').textContent = caption;
  document.getElementById('lightbox').classList.add('open');
  document.body.style.overflow='hidden';
}
function closeLightbox(){
  document.getElementById('lightbox').classList.remove('open');
  document.getElementById('lightbox-img').src='';
  document.body.style.overflow='';
}

/* =====================================================
   LOCATE ME
   ===================================================== */
/* ── Helper: build the SVG arrow icon HTML ── */
function locationIconHtml(heading){
  // If no heading, show a simple dot
  if(heading === null){
    return `<div class="user-location-wrap"><div class="user-location-dot"></div></div>`;
  }
  // Arrow SVG pointing up, rotated to compass heading
  return `<div class="user-location-wrap">
    <div class="user-location-arrow" style="transform:rotate(${heading}deg);">
      <svg width="36" height="36" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg">
        <!-- Shadow/glow -->
        <circle cx="18" cy="18" r="12" fill="rgba(66,133,244,0.2)"/>
        <!-- White border circle -->
        <circle cx="18" cy="18" r="10" fill="white"/>
        <!-- Blue fill circle -->
        <circle cx="18" cy="18" r="8.5" fill="#4285f4"/>
        <!-- Direction arrow (points up = north) -->
        <polygon points="18,6 23,20 18,17 13,20" fill="white" opacity="0.95"/>
      </svg>
    </div>
  </div>`;
}

function updateLocationMarkerIcon(){
  if(!locationMarker) return;
  const html = locationIconHtml(compassHeading);
  const icon = L.divIcon({
    className: '',
    html,
    iconSize:   [36, 36],
    iconAnchor: [18, 18]
  });
  locationMarker.setIcon(icon);
}

let locationRequestVersion = 0;

function setLocateButtonState(state = 'idle', message = ''){
  const btn = document.getElementById('fab-locate');
  if(!btn) return;
  btn.classList.toggle('locating', state === 'locating');
  btn.classList.toggle('located', state === 'located');
  const label = state === 'locating' ? 'Finding your location. Tap to cancel.'
    : state === 'located' ? 'Hide my location' : 'Locate Me';
  btn.setAttribute('aria-label', label);
  btn.setAttribute('title', label);
  btn.setAttribute('aria-pressed', String(state !== 'idle'));
  btn.setAttribute('aria-busy', String(state === 'locating'));
  const status = document.getElementById('locate-status');
  if(status) status.textContent = message || (state === 'locating' ? 'Finding your location.' : state === 'located' ? 'Your location is shown on the map.' : 'Location display is off.');
}

function stopLocationTracking(){
  locationRequestVersion++;
  if(watchId !== null && navigator.geolocation) navigator.geolocation.clearWatch(watchId);
  watchId = null;
  if(locationMarker){ if(map) map.removeLayer(locationMarker); locationMarker = null; }
  if(locationCircle){ if(map) map.removeLayer(locationCircle); locationCircle = null; }
  if(compassHandler){
    window.removeEventListener('deviceorientationabsolute', compassHandler, true);
    window.removeEventListener('deviceorientation', compassHandler, true);
    compassHandler = null;
  }
  compassHeading = null;
  setLocateButtonState();
}

function locateMe(){
  if(watchId !== null){ stopLocationTracking(); return; }
  if(!map){ alert('The map is still loading. Please try again in a moment.'); return; }
  if(location.protocol === 'file:'){
    alert('Location access requires the website link. Open the site in your browser instead of opening a downloaded HTML file.');
    return;
  }
  if(!navigator.geolocation){ alert('Location is not supported by your browser.'); return; }

  const requestVersion = ++locationRequestVersion;
  setLocateButtonState('locating');
  function startCompass(){
    if(requestVersion !== locationRequestVersion) return;
    compassHandler = event => {
      let heading = null;
      if(event.absolute && typeof event.alpha === 'number') heading = (360 - event.alpha) % 360;
      else if(typeof event.webkitCompassHeading === 'number') heading = event.webkitCompassHeading;
      else if(typeof event.alpha === 'number') heading = (360 - event.alpha) % 360;
      if(Number.isFinite(heading)){
        compassHeading = Math.round(heading);
        updateLocationMarkerIcon();
      }
    };
    window.addEventListener('deviceorientationabsolute', compassHandler, true);
    window.addEventListener('deviceorientation', compassHandler, true);
  }

  if(typeof DeviceOrientationEvent !== 'undefined' && typeof DeviceOrientationEvent.requestPermission === 'function'){
    DeviceOrientationEvent.requestPermission().then(state => { if(state === 'granted') startCompass(); }).catch(() => {});
  } else startCompass();

  try {
    watchId = navigator.geolocation.watchPosition(pos => {
      if(requestVersion !== locationRequestVersion) return;
      const { latitude:lat, longitude:lng, accuracy:acc, heading } = pos.coords;
      if(typeof heading === 'number' && Number.isFinite(heading) && compassHeading === null) compassHeading = Math.round(heading);
      setLocateButtonState('located');
      const icon = L.divIcon({ className:'', html:locationIconHtml(compassHeading), iconSize:[36,36], iconAnchor:[18,18] });
      if(!locationMarker){
        locationMarker = L.marker([lat,lng], { icon, zIndexOffset:1000 }).addTo(map);
        locationCircle = L.circle([lat,lng], { radius:acc, color:'#4285f4', fillColor:'#4285f4', fillOpacity:.08, weight:1, opacity:.5 }).addTo(map);
        map.setView([lat,lng],15);
      } else {
        locationMarker.setLatLng([lat,lng]);
        locationMarker.setIcon(icon);
        locationCircle.setLatLng([lat,lng]);
        locationCircle.setRadius(acc);
      }
    }, error => {
      if(requestVersion !== locationRequestVersion) return;
      stopLocationTracking();
      if(error.code === 1) alert('Location permission was denied. Allow location for this site in your browser settings, then try again.');
      else alert('Could not get your location. Please try again.');
    }, { enableHighAccuracy:true, timeout:15000, maximumAge:5000 });
  } catch {
    stopLocationTracking();
    alert('Could not get your location. Please try again.');
  }
}

/* =====================================================
   LEGEND
   ===================================================== */
