const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const {createUpstreamCache,validateUrl,RADAR_WMS} = require('../lib/radar-cache');
const {fixture} = require('./helpers/radar-leaflet');
const read = name => fs.readFileSync(path.join(__dirname,'..',name),'utf8');
const pause = ms => new Promise(resolve => setTimeout(resolve,ms));
const caps = RADAR_WMS+'?service=WMS&version=1.3.0&request=GetCapabilities';
const image = (time='2026-12-07T18:00:00.000Z') => RADAR_WMS+'?service=WMS&version=1.3.0&request=GetMap&layers=conus_cref_qcd&styles=&format=image/png&transparent=true&crs=EPSG:3857&bbox=-1000,-1000,1000,1000&width=1000&height=600&time='+time;
const responseImage = extra => new Response('image',{headers:{'Content-Type':'image/png',...extra}});

test('concurrent identical composite requests share one upstream call and subsequent requests reuse the cache',async () => {
  let calls = 0;
  const cache = createUpstreamCache({spacingMs:0,fetch:async () => {calls++;await pause(5);return responseImage();}});
  const results = await Promise.all(Array.from({length:20},() => cache.get(image())));
  assert.equal(calls,1); assert(results.every(r => r.status === 200));
  assert.equal((await cache.get(image())).headers['X-Cache'],'HIT');
  assert.equal(calls,1); assert.equal(cache.stats().joined,19);
});

test('the radar proxy accepts only the fixed NOAA endpoint and composite product with bounded images',() => {
  assert.equal(validateUrl(image()).hostname,'opengeo.ncep.noaa.gov');
  for (const url of [image().replace('https:','http:'),image().replace('opengeo.ncep.noaa.gov','127.0.0.1'),image().replace('conus_cref_qcd','conus_bref_qcd'),image().replace('width=1000','width=1281'),image().replace('height=600','height=901'),image().replace('EPSG:3857','EPSG:4326'),image()+'&url=https://example.com',image()+'&WIDTH=900',caps+'&layers=conus_cref_qcd',image().replace('GetMap','Delete'),image().replace('-1000,-1000,1000,1000','1000,1000,-1000,-1000')]) assert.throws(() => validateUrl(url),url);
  assert.equal(validateUrl(image()+'&_=1').href,validateUrl(image().replace('request=','REQUEST=')+'&_=999').href);
});

test('429 and Retry-After pause different radar requests rather than retrying each URL',async () => {
  let calls = 0, now = Date.parse('2026-12-07T18:00:00Z');
  const cache = createUpstreamCache({spacingMs:0,now:() => now,fetch:async () => {calls++;return new Response('',{status:429,headers:{'Retry-After':new Date(now+180000).toUTCString()}});}});
  assert.equal((await cache.get(caps)).headers['Retry-After'],'180');
  assert.equal((await cache.get(image())).status,429); assert.equal(calls,1);
});

test('an in-flight success cannot undo a cooldown set by a concurrent radar failure',async () => {
  const cache = createUpstreamCache({spacingMs:0,concurrency:2,fetch:async url => {
    if(url.includes('GetCapabilities')) {await pause(5);return new Response('',{status:403});}
    await pause(20);return responseImage();
  }});
  await Promise.all([cache.get(caps),cache.get(image())]);
  assert.equal((await cache.get(image('2026-12-07T18:02:00.000Z'))).status,429);
  assert.equal(cache.stats().upstream,2);
});

test('failed revalidation identifies a cached radar image as stale, and ETag revalidation retains its body',async () => {
  let now = 100000, calls = 0;
  const cache = createUpstreamCache({spacingMs:0,now:() => now,fetch:async (url,options) => {
    calls++;
    if(calls === 1)return responseImage({'cache-control':'max-age=1',etag:'"radar-1"'});
    assert.equal(options.headers['If-None-Match'],'"radar-1"');
    return calls === 2 ? new Response(null,{status:304,headers:{'cache-control':'max-age=1'}}) : new Response('',{status:503});
  }});
  const first = await cache.get(image()); now += 2000;
  const second = await cache.get(image()); assert.equal(second.headers['X-Cache'],'REVALIDATED'); assert.deepEqual(second.body,first.body);
  now += 2000;
  const stale = await cache.get(image()); assert.equal(stale.status,200); assert.equal(stale.headers['X-Cache-Stale'],'1'); assert.equal(stale.headers['Cache-Control'],'no-store');
});

test('radar requests stay within concurrency, spacing and memory bounds',async () => {
  let active = 0, maximum = 0; const starts = [];
  const cache = createUpstreamCache({spacingMs:15,concurrency:2,maxBytes:10,maxEntries:2,fetch:async () => {
    starts.push(Date.now());maximum = Math.max(maximum,++active);await pause(30);active--;return responseImage();
  }});
  await Promise.all([0,1,2,3].map(i => cache.get(image(`2026-12-07T18:0${i}:00.000Z`))));
  assert(maximum <= 2);assert(starts.every((at,i) => !i || at-starts[i-1] >= 10));
  assert(cache.stats().bytes <= 10);assert(cache.stats().entries <= 2);
});

test('one canceled client does not abort another subscriber, redirects and nonimage map responses are rejected',async () => {
  let calls = 0;
  const cache = createUpstreamCache({spacingMs:0,fetch:async (url,options) => {assert.equal(options.redirect,'error');calls++;await pause(5);return responseImage();}});
  const controller = new AbortController();
  const first = cache.get(image(),{signal:controller.signal}),second = cache.get(image());controller.abort();
  await assert.rejects(first,{name:'AbortError'});assert.equal((await second).status,200);assert.equal(calls,1);
  const invalid = createUpstreamCache({spacingMs:0,fetch:async () => new Response('<ServiceException/>',{headers:{'Content-Type':'text/xml'}})});
  assert.equal((await invalid.get(image())).status,502);assert.equal(invalid.stats().entries,0);
});

test('only advertised radar timestamps are selected, bounded to six frames with interval support',() => {
  const window = {},context = vm.createContext({window,URL,Date,fetch});
  vm.runInContext(read('assets/js/radar-source.js'),context);
  const frames = window.CertRadarSource.framesFromTimes('2026-12-07T17:00:00Z/2026-12-07T18:00:00Z/PT2M',Date.parse('2026-12-07T18:00:00Z'));
  assert.equal(frames.length,6);assert.equal(frames[0].path,'2026-12-07T17:50:00.000Z');assert.equal(frames[5].path,'2026-12-07T18:00:00.000Z');
  assert.equal(window.CertRadarSource.framesFromTimes('bad,2026-12-07T18:00:00Z,2026-12-07T18:00:00Z').length,1);
  assert.equal(window.CertRadarSource.framesFromTimes('bad').length,0);
});

test('the browser routes radar to the local endpoint and respects the upstream cooldown',async () => {
  let calls = 0;
  const window = {},context = vm.createContext({window,URL,Date,fetch:async url => {
    assert.match(url,/^\/api\/radar\?/);assert(!url.includes('https:'));calls++;
    return new Response('',{status:429,headers:{'Retry-After':'120'}});
  }});
  vm.runInContext(read('assets/js/radar-source.js'),context);
  await window.CertRadarRequests.fetch(caps);
  await assert.rejects(window.CertRadarRequests.fetch(image()),/taking a break/);assert.equal(calls,1);
});

test('map movement is coalesced, small pans reuse coverage, and hidden history makes no extra requests',async () => {
  const {L,map,requests} = fixture();
  const current = L.viewportWMS(RADAR_WMS,{layers:'conus_cref_qcd',time:'2026-12-07T18:00:00Z',opacity:.7}).addTo(map);
  try {
    await pause(35);
    const url = new URL(requests[0]);assert(Number(url.searchParams.get('width')) <= 1280);assert(Number(url.searchParams.get('height')) <= 900);
    map.emit('movestart');map.x += 20;map.emit('moveend');await pause(1600);assert.equal(requests.length,1);
    for(let i = 0;i < 50;i++){map.emit('movestart');map.x += 100;map.emit('moveend');}
    await pause(1700);assert.equal(requests.length,2);
    current.setOpacity(0);map.emit('movestart');map.x += 1000;map.emit('moveend');await pause(1600);assert.equal(requests.length,2);
  } finally {map.removeLayer(current);}
});

test('existing radar controls load on demand, deduplicate metadata, cache playback and stop when switched off',async () => {
  const {L,map,requests,context} = fixture();const elements = new Map();let metadata = 0;
  const element = id => {
    if(!elements.has(id))elements.set(id,{style:{},classList:{add(){},remove(){},toggle(){}},textContent:'',innerHTML:'',value:0,checked:false,disabled:false});
    return elements.get(id);
  };
  const frames = Array.from({length:3},(_,i) => ({time:Date.now()/1000-(2-i)*120,path:new Date(Date.now()-(2-i)*120000).toISOString()}));
  Object.assign(context,{L,map,document:{getElementById:element,querySelectorAll:() => [],hidden:false},CertRadarSource:{wms:RADAR_WMS,parseFrames:() => frames},
    CertRadarRequests:{fetch:async () => {metadata++;await pause(5);return new Response('<test/>');},status:() => ({stale:false,retryAt:0})},setInterval:() => 1,clearInterval(){}});
  vm.runInContext(read('assets/js/composite-radar.js'),context);
  assert.equal(requests.length,0);assert.equal(metadata,0);
  context.openRadarPanel();await context.loadRadarData();await pause(35);
  assert.equal(metadata,1);assert.equal(requests.length,1);assert.equal(element('radar-layer-toggle').checked,true);
  await context.playRadar();context.pauseRadar();assert.equal(requests.length,3);
  context.onRadarScrub('0');context.onRadarScrub('2');context.setRadarOpacity('45');await pause(35);
  assert.equal(requests.length,3);assert.equal(element('radar-scrubber').value,2);
  context.toggleRadarLayer(false);assert.equal(map.layers.size,0);assert.equal(element('radar-layer-toggle').checked,false);
});

test('the Vercel radar handler returns image bytes without exposing an unrestricted proxy',async () => {
  const cache = createUpstreamCache({spacingMs:0,fetch:async () => responseImage()});
  const context = vm.createContext({module:{exports:{}},require:() => ({createUpstreamCache:() => cache,RADAR_WMS}),URL,AbortController,setTimeout,clearTimeout});
  vm.runInContext(read('api/radar.js'),context);
  const run = async (method,url) => {
    const headers = {};const res = {setHeader:(k,v) => headers[k]=v,status(code){this.code=code;return this;},end(body){this.body=body;this.writableEnded=true;},json(body){this.body=body;this.writableEnded=true;}};
    await context.module.exports({method,url},res);return {...res,headers};
  };
  const result = await run('GET','/api/radar?'+new URL(image()).searchParams);
  assert.equal(result.code,200);assert.equal(result.headers['Content-Type'],'image/png');assert.equal(result.body.toString(),'image');
  assert.equal((await run('POST','/api/radar')).code,405);
  assert.equal((await run('GET','/api/radar?url=https://example.com')).code,400);
});
