/* NOAA composite reflectivity with bounded viewport requests and six real frames. */
let radarFrames = [], radarLayers = {};
let radarCurrentIdx = 0, radarPlaying = false, radarPlayTimer = null;
let radarPanelOpen = false, radarOverlayOn = false, radarDataLoaded = false;
let radarSpeeds = [600,300,150], radarSpeedIdx = 0, radarOpacity = 0.70;
let radarLoadPromise = null, radarLoadController = null, radarLoadedAt = 0;
let radarPlaybackController = null, radarRefreshTimer = null, radarMapHooked = false;

function toggleRadarPanel(){ radarPanelOpen ? closeRadarPanel() : openRadarPanel(); }
function openRadarPanel(){
  radarPanelOpen = true;
  document.getElementById('radar-overlay').classList.add('open');
  if (!radarDataLoaded || Date.now()-radarLoadedAt >= 300000) loadRadarData();
  else if (radarOverlayOn) showRadarLayer(radarCurrentIdx);
}
function closeRadarPanel(){
  radarPanelOpen = false;
  document.getElementById('radar-overlay').classList.remove('open');
  document.getElementById('radar-btn').classList.toggle('active',radarOverlayOn);
  pauseRadar();
  if (!radarDataLoaded) radarLoadController?.abort();
}
function closeRadarIfBg(){}

async function loadRadarData(){
  if (radarLoadPromise) return radarLoadPromise;
  const first = !radarDataLoaded;
  const loading = document.getElementById('radar-loading');
  loading.textContent = 'Loading composite radar...';
  loading.style.display = 'block';
  if (first) document.getElementById('radar-controls-wrap').style.display = 'none';
  const controller = radarLoadController = new AbortController();
  radarLoadPromise = (async () => {
    try {
      const response = await CertRadarRequests.fetch(CertRadarSource.wms+'?service=WMS&version=1.3.0&request=GetCapabilities',{signal:controller.signal});
      if (!response.ok) throw new Error('Radar is temporarily unavailable. Please try again shortly.');
      const frames = CertRadarSource.parseFrames(await response.text()).map(frame => ({...frame,label:frame.time === null ? 'Current' : formatRadarTime(frame.time)}));
      if (controller.signal.aborted) return;
      if (frames.map(f => f.path).join('|') !== radarFrames.map(f => f.path).join('|')) {
        pauseRadar();
        if (map) Object.values(radarLayers).forEach(layer => { if (map.hasLayer(layer)) map.removeLayer(layer); });
        radarLayers = {}; radarFrames = frames; radarCurrentIdx = frames.length-1;
      }
      radarDataLoaded = true; radarLoadedAt = Date.now();
      if (first && radarPanelOpen) toggleRadarLayer(true);
      buildRadarTicks(); showRadarLayer(radarCurrentIdx);
      loading.style.display = 'none';
      document.getElementById('radar-controls-wrap').style.display = 'flex';
    } catch (error) {
      if (error.name !== 'AbortError') {
        loading.textContent = error.message || 'Composite radar is temporarily unavailable.';
        if (radarDataLoaded) document.getElementById('radar-controls-wrap').style.display = 'flex';
      }
    } finally { radarLoadPromise = null; radarLoadController = null; }
  })();
  return radarLoadPromise;
}
function formatRadarTime(unixTs){
  return new Date(unixTs*1000).toLocaleTimeString('en-US',{timeZone:'America/Chicago',hour:'numeric',minute:'2-digit',hour12:true});
}
function getOrCreateLayer(idx){
  const frame = radarFrames[idx];
  if (!radarLayers[frame.path]) {
    const layer = radarLayers[frame.path] = L.viewportWMS(CertRadarSource.wms,{
      layers:'conus_cref_qcd',format:'image/png',transparent:true,version:'1.3.0',
      ...(frame.time === null ? {} : {time:frame.path}),opacity:0,
      attribution:'NOAA/NWS MRMS',className:'radar-viewport',
    });
    layer.on('error',() => {
      if (!radarOverlayOn) return;
      pauseRadar();
      const badge = document.getElementById('radar-time-badge');
      badge.textContent = 'Unavailable'; badge.className = 'ro-badge';
      const loading = document.getElementById('radar-loading');
      loading.textContent = 'Radar is taking a break. Please try again shortly.'; loading.style.display = 'block';
    });
    layer.on('load',() => {
      if (radarFrames[radarCurrentIdx]?.path === frame.path) updateRadarUI(radarCurrentIdx);
    });
  }
  return radarLayers[frame.path];
}
function toggleRadarLayer(on){
  radarOverlayOn = Boolean(on);
  document.getElementById('radar-layer-toggle').checked = radarOverlayOn;
  document.getElementById('radar-btn').classList.toggle('active',radarOverlayOn);
  if (radarOverlayOn) {
    if (radarFrames.length) showRadarLayer(radarCurrentIdx);
    if (!radarRefreshTimer) radarRefreshTimer = setInterval(() => {
      if (!document.hidden && window.currentUserProfile && radarOverlayOn && !radarPlaying && Date.now()-radarLoadedAt >= 300000 && Date.now() >= CertRadarRequests.status().retryAt) loadRadarData();
    },60000);
  } else {
    pauseRadar(); clearInterval(radarRefreshTimer); radarRefreshTimer = null;
    if (map) Object.values(radarLayers).forEach(layer => { if (map.hasLayer(layer)) map.removeLayer(layer); });
  }
}
function showRadarLayer(idx){
  if (!map || !radarFrames[idx]) return;
  if (radarMapHooked !== map) { map.on('movestart',pauseRadar); radarMapHooked = map; }
  Object.values(radarLayers).forEach(layer => layer.setOpacity(0));
  if (radarOverlayOn) {
    const layer = getOrCreateLayer(idx); layer.setOpacity(radarOpacity);
    if (!map.hasLayer(layer)) layer.addTo(map);
  }
  updateRadarUI(idx);
}
function updateRadarUI(idx){
  const frame = radarFrames[idx]; if (!frame) return;
  document.getElementById('radar-time-label').textContent = frame.label;
  const badge = document.getElementById('radar-time-badge');
  const latest = idx === radarFrames.length-1;
  badge.textContent = CertRadarRequests.status().stale ? 'Cached' : frame.time === null ? 'No history' : Date.now()-frame.time*1000 > 900000 ? 'Older' : latest ? 'Latest' : 'Past';
  badge.className = 'ro-badge'+(badge.textContent === 'Latest' ? ' live' : '');
  document.getElementById('radar-scrubber').value = idx;
  document.querySelectorAll('.ro-tick').forEach((tick,i) => tick.classList.toggle('active',i === idx));
}
function buildRadarTicks(){
  const scrubber = document.getElementById('radar-scrubber');
  scrubber.max = radarFrames.length-1; scrubber.value = radarCurrentIdx; scrubber.disabled = radarFrames.length < 2;
  document.getElementById('radar-play-btn').disabled = radarFrames.length < 2;
  document.getElementById('radar-ticks').innerHTML = radarFrames.map((_,i) => `<div class="ro-tick${i === radarCurrentIdx ? ' active' : ''}"></div>`).join('');
}
function onRadarScrub(value){
  const idx = Number(value);
  if (!Number.isInteger(idx) || !radarFrames[idx]) return;
  pauseRadar(); radarCurrentIdx = idx; showRadarLayer(idx);
}
function toggleRadarPlay(){ radarPlaying ? pauseRadar() : playRadar(); }
function waitForRadarLayer(layer,signal){
  if (signal.aborted) return Promise.reject(Object.assign(new Error('Canceled'),{name:'AbortError'}));
  if (layer.isReady()) return Promise.resolve();
  return new Promise((resolve,reject) => {
    let done = false;
    const finish = error => {
      if (done) return; done = true; clearTimeout(timer);
      layer.off('load',loaded); layer.off('error',failed); signal.removeEventListener('abort',canceled);
      error ? reject(error) : resolve();
    };
    const loaded = () => finish(), failed = event => finish(event?.error || new Error('Radar unavailable'));
    const canceled = () => finish(Object.assign(new Error('Canceled'),{name:'AbortError'}));
    const timer = setTimeout(() => finish(new Error('Radar image timed out')),25000);
    layer.once('load',loaded); layer.once('error',failed); signal.addEventListener('abort',canceled,{once:true});
  });
}
async function playRadar(){
  if (!radarOverlayOn || radarFrames.length < 2 || radarPlaying) return;
  radarPlaying = true;
  document.getElementById('radar-play-btn').textContent = '\u23F8';
  const controller = radarPlaybackController = new AbortController();
  try {
    // Six images maximum; load them one at a time, then animate the cached images.
    for (let i = 0; i < radarFrames.length; i++) {
      const layer = getOrCreateLayer(i);
      document.getElementById('radar-time-badge').textContent = `Loading ${i+1}/${radarFrames.length}`;
      const ready = waitForRadarLayer(layer,controller.signal);
      if (!map.hasLayer(layer)) layer.addTo(map);
      else if (!layer.isReady()) layer.redraw();
      await ready;
    }
    if (controller.signal.aborted || !radarPlaying || !radarOverlayOn) return;
    if (radarCurrentIdx >= radarFrames.length-1) radarCurrentIdx = 0;
    stepRadar();
  } catch (error) {
    if (error.name !== 'AbortError') {
      const loading = document.getElementById('radar-loading');
      loading.textContent = 'Radar playback is unavailable. The latest loaded image is still shown.'; loading.style.display = 'block';
      pauseRadar();
    }
  }
}
function pauseRadar(){
  radarPlaying = false; radarPlaybackController?.abort(); radarPlaybackController = null;
  document.getElementById('radar-play-btn').textContent = '\u25B6';
  if (radarPlayTimer) { clearTimeout(radarPlayTimer); radarPlayTimer = null; }
  const currentLayer = radarFrames[radarCurrentIdx] && radarLayers[radarFrames[radarCurrentIdx].path];
  if (map) Object.values(radarLayers).forEach(layer => { if (layer !== currentLayer && layer.isLoading() && map.hasLayer(layer)) map.removeLayer(layer); });
}
function stepRadar(){
  if (!radarPlaying || !radarOverlayOn) return;
  showRadarLayer(radarCurrentIdx);
  if (radarCurrentIdx >= radarFrames.length-1) radarPlayTimer = setTimeout(pauseRadar,1500);
  else radarPlayTimer = setTimeout(() => { radarCurrentIdx++; stepRadar(); },radarSpeeds[radarSpeedIdx]);
}
function cycleRadarSpeed(){
  radarSpeedIdx = (radarSpeedIdx+1)%radarSpeeds.length;
  document.getElementById('radar-speed-btn').textContent = ['1x','2x','4x'][radarSpeedIdx];
}
function setRadarOpacity(value){
  const opacity = Number(value)/100;
  if (!Number.isFinite(opacity)) return;
  radarOpacity = Math.max(0,Math.min(1,opacity));
  if (radarOverlayOn && radarFrames[radarCurrentIdx]) getOrCreateLayer(radarCurrentIdx).setOpacity(radarOpacity);
}
