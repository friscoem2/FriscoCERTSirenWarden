const { createUpstreamCache, RADAR_WMS } = require('../lib/radar-cache');

// Public NOAA images only. No app credentials or member data enter this cache.
const cache = createUpstreamCache({ maxBodyBytes:4*1024*1024, timeoutMs:18000 });

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control','no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  if (!['GET','HEAD'].includes(req.method)) {
    res.setHeader('Allow','GET, HEAD');
    return res.status(405).json({ error:'Method not allowed.' });
  }
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(),25000);
  res.once?.('close',() => { if (!res.writableEnded) controller.abort(); });
  try {
    const incoming = new URL(req.url,'https://localhost');
    const result = await cache.get(RADAR_WMS + incoming.search,{signal:controller.signal});
    if (res.destroyed || res.writableEnded) return;
    for (const [key,value] of Object.entries(result.headers)) res.setHeader(key,value);
    res.status(result.status).end(req.method === 'HEAD' ? undefined : result.body);
  } catch (error) {
    if (res.destroyed || res.writableEnded) return;
    res.status(error.name === 'AbortError' ? 504 : 502).json({error:'Radar is temporarily unavailable. Please try again shortly.'});
  } finally { clearTimeout(timeout); }
};
