/* Composite product and request policy adapted from the Frisco weather map. */
(function () {
  'use strict';
  const wms = 'https://opengeo.ncep.noaa.gov/geoserver/conus/ows';
  let retryAt = 0, stale = false;
  window.CertRadarRequests = {
    async fetch(input, init = {}) {
      const url = new URL(input);
      if (url.origin !== new URL(wms).origin || url.pathname !== '/geoserver/conus/ows') throw new Error('Unsupported radar source');
      if (Date.now() < retryAt) throw new Error('Radar service is taking a break. Please try again shortly.');
      const response = await fetch('/api/radar?' + url.searchParams.toString(), init);
      const header = response.headers.get('retry-after');
      const delay = header && /^\d+(?:\.\d+)?$/.test(header) ? Number(header)*1000 : header ? Date.parse(header)-Date.now() : 0;
      if (delay > 0) retryAt = Math.max(retryAt, Date.now()+delay);
      else if ([403,429,503].includes(response.status)) retryAt = Math.max(retryAt, Date.now()+60000);
      stale = response.headers.get('x-cache-stale') === '1';
      return response;
    },
    status:() => ({retryAt, stale}),
  };

  function framesFromTimes(text, now = Date.now()) {
    const times = [];
    for (const value of String(text || '').split(',').slice(-1000)) {
      if (!value.includes('/')) { times.push(Date.parse(value.trim())); continue; }
      const [start,end,period] = value.trim().split('/');
      const parts = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(period || '');
      const step = parts ? ((Number(parts[1] || 0)*24+Number(parts[2] || 0))*3600+Number(parts[3] || 0)*60+Number(parts[4] || 0))*1000 : 0;
      const first = Date.parse(start), last = Date.parse(end);
      if (!(step > 0) || !Number.isFinite(first) || !Number.isFinite(last)) continue;
      for (let i = 5; i >= 0; i--) if (last-i*step >= first) times.push(last-i*step);
    }
    const all = [...new Set(times.filter(Number.isFinite))].sort((a,b) => a-b);
    const recent = all.filter(ms => ms >= now-35*60000 && ms <= now+60000);
    return (recent.length >= 2 ? recent : all).slice(-6).map(ms => ({time:ms/1000, path:new Date(ms).toISOString()}));
  }
  function parseFrames(xml) {
    const doc = new DOMParser().parseFromString(xml,'text/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('Radar metadata could not be read.');
    const layer = [...doc.getElementsByTagNameNS('*','Layer')].find(node =>
      [...node.children].some(child => child.localName === 'Name' && child.textContent.trim().replace(/^conus:/,'') === 'conus_cref_qcd'));
    if (!layer) throw new Error('Composite radar is unavailable.');
    let dimension;
    for (let node = layer; node && !dimension; node = node.parentElement) dimension = [...node.children].find(child =>
      ['Dimension','Extent'].includes(child.localName) && (child.getAttribute('name') || '').toLowerCase() === 'time');
    const frames = framesFromTimes(dimension?.textContent);
    // An untimed current image is honest when the service advertises no history.
    return frames.length ? frames : [{time:null,path:'current'}];
  }
  window.CertRadarSource = {wms, framesFromTimes, parseFrames};
})();
