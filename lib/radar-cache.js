'use strict';

// A bounded cache and request queue for public, read-only weather endpoints.
// It is deliberately not a general-purpose URL proxy.
const RADAR_WMS = 'https://opengeo.ncep.noaa.gov/geoserver/conus/ows';
function validateUrl(input) {
  const url = new URL(input);
  if (url.origin !== new URL(RADAR_WMS).origin || url.pathname !== '/geoserver/conus/ows' ||
      url.username || url.password || url.port || url.hash || url.search.length > 2048) throw new Error('Unsupported radar endpoint');
  const allowed = new Set(['service','version','request','layers','styles','format','transparent','crs','bbox','width','height','time']);
  const normalized = new URLSearchParams();
  for (const [raw,value] of url.searchParams) {
    if (['_','_ts','cacheBust','cb'].includes(raw)) continue;
    const key = raw.toLowerCase();
    if (!allowed.has(key) || normalized.has(key)) throw new Error('Unsupported or duplicate radar parameter');
    normalized.set(key,value);
  }
  const request = String(normalized.get('request') || '').toLowerCase();
  if (!['getmap','getcapabilities'].includes(request) ||
      String(normalized.get('service') || '').toUpperCase() !== 'WMS' || normalized.get('version') !== '1.3.0') throw new Error('Unsupported radar request');
  normalized.set('request',request === 'getmap' ? 'GetMap' : 'GetCapabilities');
  normalized.set('service','WMS');
  if (request === 'getmap') {
    if (normalized.get('layers') !== 'conus_cref_qcd' || normalized.get('format') !== 'image/png' ||
        normalized.get('crs') !== 'EPSG:3857' || normalized.get('transparent') !== 'true' || normalized.get('styles')) throw new Error('Only composite reflectivity images are supported');
    const width = Number(normalized.get('width')), height = Number(normalized.get('height'));
    if (!Number.isInteger(width) || width < 1 || width > 1280 || !Number.isInteger(height) || height < 1 || height > 900) throw new Error('Radar image dimensions exceed the limit');
    const bbox = (normalized.get('bbox') || '').split(',').map(Number);
    if (bbox.length !== 4 || !bbox.every(Number.isFinite) || bbox[0] >= bbox[2] || bbox[1] >= bbox[3] || bbox.some(n => Math.abs(n) > 40075017)) throw new Error('Invalid radar bounds');
    const time = normalized.get('time');
    if (time && (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(time) || !Number.isFinite(Date.parse(time)))) throw new Error('Invalid radar frame time');
  } else if ([...normalized.keys()].some(key => !['service','version','request'].includes(key))) throw new Error('Unsupported radar metadata parameter');
  normalized.sort();url.search = normalized.toString();return url;
}
function policyFor(url) {
  return {ttl:url.searchParams.get('request') === 'GetCapabilities' ? 300000 : url.searchParams.has('time') ? 3600000 : 60000,stale:3600000};
}

function createUpstreamCache(options={}) {
  const upstreamFetch=options.fetch || globalThis.fetch, now=options.now || Date.now;
  const spacing=options.spacingMs ?? 500, concurrency=options.concurrency ?? 2;
  const budget=options.maxBytes ?? 48*1024*1024, maxEntries=options.maxEntries ?? 256;
  const maxBody=options.maxBodyBytes ?? 8*1024*1024;
  const cache=new Map(), pending=new Map(), origins=new Map(), queue=[];
  let memory=0, active=0, nextStart=0, timer=null;
  const counters={upstream:0,hits:0,joined:0,stale:0,errors:0,aborted:0,blocked:0};
  const abortError=()=>Object.assign(new Error('Request cancelled'),{name:'AbortError'});
  const originState=origin=>{
    if(!origins.has(origin))origins.set(origin,{requests:0,errors:0,lastStatus:null,blockedUntil:0,failures:0});
    return origins.get(origin);
  };
  const errorResponse=(status,message,retry=0)=>({status,body:Buffer.from(JSON.stringify({error:message,retryAfter:retry})),headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...(retry?{'Retry-After':String(retry)}:{})}});
  function cachedResponse(entry,kind='HIT',retry=0) {
    return {status:200,body:entry.body,headers:{...entry.headers,'X-Cache':kind,'Age':String(Math.max(0,Math.floor((now()-entry.at)/1000))),...(kind==='STALE'?{'X-Cache-Stale':'1','Warning':'110 - "Response is stale"','Cache-Control':'no-store'}:{}),...(retry?{'Retry-After':String(retry)}:{})}};
  }
  function put(key,entry) {
    if(cache.has(key)){memory-=cache.get(key).body.length;cache.delete(key);}
    if(entry.body.length>budget)return;
    cache.set(key,entry);memory+=entry.body.length;
    while(memory>budget || cache.size>maxEntries){const oldest=cache.keys().next().value;memory-=cache.get(oldest).body.length;cache.delete(oldest);}
  }
  function staleOrError(job,status,message,retry) {
    if(job.previous && now()-job.previous.at<=job.policy.stale){counters.stale++;return cachedResponse(job.previous,'STALE',retry);}
    return errorResponse(status,message,retry);
  }
  function retryDelay(header,status,failures) {
    let delay=header && /^\d+(?:\.\d+)?$/.test(header)?Number(header)*1000:header?Date.parse(header)-now():0;
    if(!(delay>0))delay=(status===403?120000:status===429?60000:15000)*2**Math.min(3,failures-1);
    // A long Retry-After is respected rather than capped away.
    return Math.max(1000,delay);
  }
  async function readBody(response) {
    const reader=response.body?.getReader();
    if(!reader){const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>maxBody)throw new Error('Upstream response too large');return bytes;}
    const chunks=[];let size=0;
    while(true){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBody){await reader.cancel();throw new Error('Upstream response too large');}chunks.push(Buffer.from(value));}
    return Buffer.concat(chunks);
  }
  async function run(job) {
    const state=originState(job.url.origin);
    if(state.blockedUntil>now()){counters.blocked++;return staleOrError(job,429,'Weather service is paused after an upstream error',Math.ceil((state.blockedUntil-now())/1000));}
    const headers={Accept:'*/*','User-Agent':options.userAgent || 'FriscoCERTSirenWarden/1.0 (https://frisco-cert-siren-warden.vercel.app)'};
    if(job.previous?.etag)headers['If-None-Match']=job.previous.etag;
    if(job.previous?.modified)headers['If-Modified-Since']=job.previous.modified;
    const deadline=setTimeout(()=>job.controller.abort(),options.timeoutMs ?? 20000);
    try {
      counters.upstream++;state.requests++;
      const response=await upstreamFetch(job.url.href,{headers,signal:job.controller.signal,redirect:'error'});
      state.lastStatus=response.status;
      if([403,429,503].includes(response.status)) {
        state.errors++;state.failures++;counters.errors++;
        const delay=retryDelay(response.headers.get('retry-after'),response.status,state.failures);
        state.blockedUntil=now()+delay;
        await response.body?.cancel();
        return staleOrError(job,response.status,'Weather service temporarily unavailable; automatic requests are paused',Math.ceil(delay/1000));
      }
      if(!response.ok && response.status!==304){state.errors++;counters.errors++;await response.body?.cancel();return staleOrError(job,response.status,'Upstream request failed',0);}
      const cc=response.headers.get('cache-control') || '';
      const maxAge=/(?:^|,)\s*max-age=(\d+)/i.exec(cc);
      const ttl=/no-store|no-cache/i.test(cc)?0:maxAge?Math.min(job.policy.ttl,Number(maxAge[1])*1000):job.policy.ttl;
      let entry;
      if(response.status===304 && job.previous)entry={...job.previous,at:now(),expires:now()+ttl};
      else {
        const body=await readBody(response);
        const type=response.headers.get('content-type') || 'application/octet-stream';
        // GeoServer can return an XML exception with HTTP 200. Do not cache it as an image.
        if(String(job.url.searchParams.get('request')).toLowerCase()==='getmap' && !type.startsWith('image/'))throw new Error('Radar service did not return an image');
        entry={body,at:now(),expires:now()+ttl,etag:response.headers.get('etag'),modified:response.headers.get('last-modified'),headers:{'Content-Type':type,'Cache-Control':'private, max-age='+Math.floor(ttl/1000)}};
      }
      // A response already in flight must not cancel a cooldown established by
      // a concurrent 403/429/503 from the same service.
      if(state.blockedUntil<=now()){state.failures=0;state.blockedUntil=0;}
      put(job.key,entry);
      return cachedResponse(entry,response.status===304?'REVALIDATED':'MISS');
    }catch(error){
      if(job.controller.signal.aborted){counters.aborted++;throw abortError();}
      counters.errors++;state.errors++;
      return staleOrError(job,502,error.message || 'Upstream request failed',0);
    }finally{clearTimeout(deadline);}
  }
  function pump() {
    if(timer){clearTimeout(timer);timer=null;}
    while(queue.length && queue[0].controller.signal.aborted){const job=queue.shift();if(pending.get(job.key)===job)pending.delete(job.key);job.reject(abortError());}
    if(!queue.length || active>=concurrency)return;
    const delay=nextStart-now();
    if(delay>0){timer=setTimeout(pump,delay);return;}
    const job=queue.shift();job.started=true;active++;nextStart=now()+spacing;
    run(job).then(job.resolve,job.reject).finally(()=>{if(pending.get(job.key)===job)pending.delete(job.key);active--;pump();});
    if(queue.length && active<concurrency)timer=setTimeout(pump,Math.max(0,nextStart-now()));
  }
  function subscribe(job,signal) {
    job.consumers++;
    return new Promise((resolve,reject)=>{
      let finished=false;
      const release=()=>{if(finished)return false;finished=true;job.consumers--;signal?.removeEventListener('abort',cancel);return true;};
      const cancel=()=>{if(!release())return;if(job.consumers===0)job.controller.abort();reject(abortError());pump();};
      if(signal?.aborted){cancel();return;}
      signal?.addEventListener('abort',cancel,{once:true});
      job.promise.then(result=>{if(release())resolve(result);},error=>{if(release())reject(error);});
    });
  }
  function get(input,{signal}={}) {
    if(signal?.aborted)return Promise.reject(abortError());
    let url;try{url=validateUrl(input);}catch(error){return Promise.resolve(errorResponse(400,error.message));}
    const key=url.href, previous=cache.get(key);
    if(previous && previous.expires>now()){counters.hits++;cache.delete(key);cache.set(key,previous);return Promise.resolve(cachedResponse(previous));}
    if(pending.has(key) && !pending.get(key).controller.signal.aborted){counters.joined++;return subscribe(pending.get(key),signal);}
    const job={key,url,previous,policy:policyFor(url),controller:new AbortController(),consumers:0,started:false};
    const state=originState(url.origin);
    if(state.blockedUntil>now()){counters.blocked++;return Promise.resolve(staleOrError(job,429,'Weather service is paused after an upstream error',Math.ceil((state.blockedUntil-now())/1000)));}
    if(queue.length>48)return Promise.resolve(errorResponse(503,'Request queue is full; allow the current map to finish loading',5));
    job.promise=new Promise((resolve,reject)=>{job.resolve=resolve;job.reject=reject;});
    job.promise.catch(()=>{});
    // Subscribers attach before the first queued job can run.
    pending.set(key,job);queue.push(job);queueMicrotask(pump);
    return subscribe(job,signal);
  }
  return {get,stats:()=>({ ...counters,entries:cache.size,bytes:memory,active,queued:queue.length,origins:Object.fromEntries([...origins].map(([origin,s])=>[origin,{...s,pausedForSeconds:Math.max(0,Math.ceil((s.blockedUntil-now())/1000))}])) })};
}
module.exports={createUpstreamCache,validateUrl,policyFor,RADAR_WMS};
