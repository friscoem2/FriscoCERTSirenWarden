function getNextWednesdayNoon(){
  return new Date(CertTestPeriod.schedule(assignmentNow()).nextTestAt);
}

function startFreshnessTimer(){
  if(freshnessInterval) clearInterval(freshnessInterval);
  function tick(){
    syncTestPeriodUi();
    const now = assignmentNow();
    const state = currentTestPeriodState();
    const dot = document.getElementById('freshness-dot');
    const label = document.getElementById('freshness-label');
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
      timeZone:'America/Chicago', weekday:'short', hour:'2-digit', minute:'2-digit', hourCycle:'h23',
    }).formatToParts(new Date(now)).map(part => [part.type, part.value]));
    if(parts.weekday === 'Wed' && parts.hour === '12' && Number(parts.minute) < 3){
      label.textContent = 'SIREN TEST IN PROGRESS';
      dot.style.background = '#dc2626';
      return;
    }
    if(state.reportDue){
      const seconds = Math.max(0, Math.floor((state.reportAssignment.reportDeadlineAt - now) / 1000));
      const days = Math.floor(seconds / 86400);
      const hours = Math.floor((seconds % 86400) / 3600);
      const minutes = Math.floor((seconds % 3600) / 60);
      label.textContent = `Report due in ${days ? days + 'd ' : ''}${hours}h ${String(minutes).padStart(2, '0')}m`;
      dot.style.background = '#f59e0b';
      return;
    }
    const diff = Math.max(0, Math.floor((getNextWednesdayNoon().getTime() - now) / 1000));
    const days = Math.floor(diff / 86400);
    const hours = Math.floor((diff % 86400) / 3600);
    const minutes = Math.floor((diff % 3600) / 60);
    const seconds = diff % 60;
    label.textContent = days > 0 ? `Next test in ${days}d ${hours}h ${minutes}m`
      : hours > 0 ? `Next test in ${hours}h ${minutes}m ${seconds}s`
      : `Next test in ${minutes}m ${seconds}s`;
    dot.style.background = diff > 86400 ? '#10b981' : diff > 3600 ? '#f59e0b' : '#dc2626';
  }
  tick();
  freshnessInterval = setInterval(tick, 1000);
}

/* =====================================================
   WEATHER — Open-Meteo, 7-day fetch, tabbed display
   ===================================================== */
const WMO = {
  0:  ['☀️','Clear'],
  1:  ['🌤️','Mostly Clear'],  2: ['⛅','Partly Cloudy'], 3: ['☁️','Overcast'],
  45: ['🌫️','Fog'],           48: ['🌫️','Icy Fog'],
  51: ['🌦️','Light Drizzle'], 53: ['🌦️','Drizzle'],     55: ['🌧️','Heavy Drizzle'],
  61: ['🌧️','Light Rain'],    63: ['🌧️','Rain'],         65: ['🌧️','Heavy Rain'],
  71: ['🌨️','Light Snow'],    73: ['🌨️','Snow'],         75: ['❄️','Heavy Snow'],
  77: ['🌨️','Snow Grains'],
  80: ['🌦️','Light Showers'], 81: ['🌧️','Showers'],      82: ['⛈️','Heavy Showers'],
  85: ['🌨️','Snow Showers'],  86: ['❄️','Heavy Snow Showers'],
  95: ['⛈️','Thunderstorm'],  96: ['⛈️','T-Storm + Hail'], 99: ['⛈️','T-Storm + Hail'],
};

let wxData = null;

function fetchWeather(){
  // Always fetch 7 days so all tabs work
  const url = 'https://api.open-meteo.com/v1/forecast?latitude=33.1507&longitude=-96.8236&daily=weathercode,temperature_2m_max,temperature_2m_min,windspeed_10m_max,windgusts_10m_max,winddirection_10m_dominant&temperature_unit=fahrenheit&windspeed_unit=mph&timezone=America%2FChicago&forecast_days=7';
  fetch(url)
    .then(r => r.json())
    .then(d => {
      wxData = d.daily;
      // Update the weather menu icon to reflect today's conditions
      const code = wxData.weathercode[0];
      const icon = (WMO[code] || ['🌡️',''])[0];
      const btn = document.getElementById('fab-weather');
      if(btn) btn.innerHTML = `<span>${icon}</span><span>Weather</span>`;
    })
    .catch(() => { wxData = null; });
}

function openWeatherPanel(){
  wxFabOpen = true;
  document.getElementById('weather-panel').classList.add('open');
  renderWeather(currentWxDays);
}
function closeWeatherPanel(){
  wxFabOpen = false;
  document.getElementById('weather-panel').classList.remove('open');
}
function closeWxIfBg(e){ if(e.target===document.getElementById('weather-panel')) closeWeatherPanel(); }

function switchWxTab(days){
  currentWxDays = days;
  // Update tab active state
  document.querySelectorAll('.wx-tab').forEach(t=>{
    t.classList.toggle('active', parseInt(t.dataset.days)===days);
  });
  // Update subtitle
  document.getElementById('wx-subtitle').textContent = `${days}-Day Forecast — Frisco, TX`;
  renderWeather(days);
}

function degToCompass(deg){
  return ['N','NE','E','SE','S','SW','W','NW'][Math.round(deg/45)%8];
}

/* Determine the display label for a date index.
   Returns "Today", "Tomorrow", or the day name.
   Also returns whether the real calendar day is Wednesday. */
function getDayInfo(dateStr, index){
  // dateStr is "YYYY-MM-DD" from Open-Meteo (CT local date)
  const parts = dateStr.split('-');
  const d = new Date(parseInt(parts[0]), parseInt(parts[1])-1, parseInt(parts[2]));
  const isWed = d.getDay() === 3; // 3 = Wednesday

  const DAYS = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'];
  let label;
  if(index === 0)      label = 'Today';
  else if(index === 1) label = 'Tomorrow';
  else                 label = DAYS[d.getDay()];

  return { label, isWed };
}

function renderWeather(days){
  const body = document.getElementById('wx-panel-body');
  if(!body) return;

  if(!wxData){
    body.innerHTML = '<div class="wx-error">⚠️ Weather unavailable. Please check your connection.</div>';
    return;
  }

  const count = Math.min(days, wxData.time.length);
  let html = `<div class="wx-days-wrap days-${days}"><div class="wx-days">`;

  for(let i = 0; i < count; i++){
    const { label, isWed } = getDayInfo(wxData.time[i], i);
    const code  = wxData.weathercode[i];
    const hi    = Math.round(wxData.temperature_2m_max[i]);
    const lo    = Math.round(wxData.temperature_2m_min[i]);
    const wind  = Math.round(wxData.windspeed_10m_max[i]);
    const gust  = wxData.windgusts_10m_max ? Math.round(wxData.windgusts_10m_max[i]) : null;
    const dir   = wxData.winddirection_10m_dominant ? degToCompass(wxData.winddirection_10m_dominant[i]) : null;
    const [emoji, cond] = WMO[code] || ['🌡️','Unknown'];

    const wedClass  = isWed ? ' is-wednesday' : '';
    const wedBadge  = isWed ? '<div class="wx-wed-badge">⭐ Test Day</div>' : '';
    const nameClass = isWed ? ' is-wednesday' : '';
    const windLine  = dir ? `💨 ${dir} ${wind} mph` : `💨 ${wind} mph`;
    const gustLine  = gust ? `<div class="wx-gust">Gusts ${gust} mph</div>` : '';

    html += `<div class="wx-day${wedClass}">
      ${wedBadge}
      <div class="wx-day-name${nameClass}">${label}</div>
      <div class="wx-emoji">${emoji}</div>
      <div class="wx-cond">${cond}</div>
      <div class="wx-temps">${hi}° <span>/ ${lo}°</span></div>
      <div class="wx-wind">${windLine}</div>
      ${gustLine}
    </div>`;
  }

  html += '</div></div>';
  body.innerHTML = html;
}

/* =====================================================
   AUDIBLE RANGE COVERAGE MODE
   ===================================================== */
let coverageMode    = false;
let coverageLayers  = []; // { circle, label } for each siren
let allSirens       = []; // full siren list, stored on load
