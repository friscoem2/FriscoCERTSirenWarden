const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const period = require('../assets/js/siren-schedule');
const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

function dom(){
  const elements = new Map(), handlers = {};
  const document = {
    activeElement:null, hidden:false, handlers,
    addEventListener(name, callback){ (handlers[name] ||= []).push(callback); },
    querySelectorAll(){ return []; },
    documentElement:{ style:{ setProperty(){} } },
  };
  function element(id){
    if(!elements.has(id)){
      const classes = new Set();
      elements.set(id, {
        id, textContent:'', innerHTML:'', value:'', disabled:false, hidden:false,
        style:{}, attributes:{}, isConnected:true, scrollTop:0,
        classList:{ add(...names){ names.forEach(name => classes.add(name)); }, remove(...names){ names.forEach(name => classes.delete(name)); },
          contains(name){ return classes.has(name); }, toggle(name, force){ if(force ?? !classes.has(name)) classes.add(name); else classes.delete(name); } },
        setAttribute(name,value){ this.attributes[name] = value; },
        focus(){ document.activeElement = this; }, getClientRects(){ return this.hidden ? [] : [{}]; }, querySelector(){ return null; }, querySelectorAll(){ return []; },
      });
    }
    return elements.get(id);
  }
  document.getElementById = element;
  return { document, element };
}

function tour(){
  const ui = dom();
  let writes = 0;
  const forbidden = () => { writes++; throw new Error('Tour must not call a real application action'); };
  const ctx = vm.createContext({ document:ui.document, CertTestPeriod:period,
    fetch:forbidden, openReportForm:forbidden, openSignupForm:forbidden,
    assignmentNow:() => Date.parse('2026-11-30T23:00:00Z'),
  });
  vm.runInContext(read('assets/js/07-volunteer-tour.js'), ctx);
  return { ...ui, ctx, writes:() => writes };
}

test('orientation navigation updates progress, bounds steps, and returns focus when finished', () => {
  const app = tour(), opener = app.element('tour-btn');
  opener.focus(); app.ctx.openTour();
  assert.equal(app.element('tour-backdrop').attributes['aria-hidden'], 'false');
  assert.equal(app.element('tour-step-label').textContent, 'Step 1 of 7');
  assert.equal(app.document.activeElement.id, 'tour-title');
  assert.equal(app.element('tour-prev').disabled, true);
  app.ctx.tourPrev();
  assert.equal(app.element('tour-step-label').textContent, 'Step 1 of 7');
  app.ctx.tourGoTo(3);
  assert.equal(app.element('tour-progress').attributes['aria-valuenow'], '4');
  assert.match(app.element('tour-body').innerHTML, /Following<br>Wednesday<br>12:05 PM/);
  app.ctx.tourGoTo(6);
  assert.equal(app.element('tour-next').textContent, 'Return to map');
  app.ctx.tourNext();
  assert.equal(app.element('tour-backdrop').attributes['aria-hidden'], 'true');
  assert.equal(app.document.activeElement, opener);
});

test('orientation examples never reserve a real siren or send a real report', () => {
  const app = tour(); app.ctx.openTour();
  app.ctx.tourGoTo(2); app.ctx.tourPracticeReservation();
  assert.equal(app.element('tour-reserve-example').disabled, true);
  assert.match(app.element('tour-reservation-result').textContent, /No reservation was made here/);
  app.ctx.tourGoTo(4); app.ctx.tourPracticeNext();
  assert.match(app.element('tour-practice-message').textContent, /Choose Yes, No, or Unsure/);
  app.ctx.tourPracticeField('heard','Unsure'); app.ctx.tourPracticeNext();
  assert.match(app.element('tour-practice-host').innerHTML, /Any damage or abnormalities/);
  app.ctx.tourFinishPractice();
  assert.match(app.element('tour-practice-message').textContent, /Choose whether/);
  app.ctx.tourPracticeField('damage','Yes'); app.ctx.tourFinishPractice();
  assert.match(app.element('tour-practice-message').textContent, /Add a short example issue/);
  app.ctx.tourPracticeField('note','Vegetation blocks the view'); app.ctx.tourFinishPractice();
  assert.match(app.element('tour-practice-host').innerHTML, /Practice complete/);
  assert.match(app.element('tour-practice-host').innerHTML, /No report was sent/);
  assert.equal(app.writes(), 0);
});

test('practice values survive lesson navigation, escape entered text, and reset when reopened', () => {
  const app = tour(); app.ctx.openTour(); app.ctx.tourGoTo(4);
  app.ctx.tourPracticeField('heard','No'); app.ctx.tourPracticeNext();
  app.ctx.tourPracticeField('damage','Yes');
  app.ctx.tourPracticeField('note','</textarea><script>alert(1)</script>');
  app.ctx.tourGoTo(5); app.ctx.tourGoTo(4);
  const body = app.element('tour-body').innerHTML;
  assert.match(body, /&lt;\/textarea&gt;&lt;script&gt;/);
  assert.doesNotMatch(body, /<script>/);
  assert.match(body, /value="Yes" checked/);
  app.ctx.closeTour(); app.ctx.openTour(); app.ctx.tourGoTo(4);
  assert.match(app.element('tour-body').innerHTML, /Practice step 1 of 2/);
  assert.doesNotMatch(app.element('tour-body').innerHTML, /value="No" checked/);
});

test('timing preview illustrates the real noon reporting gate and legend selection remains descriptive', () => {
  const app = tour(); app.ctx.openTour(); app.ctx.tourGoTo(3);
  app.ctx.tourPreviewTiming('before');
  assert.equal(app.element('tour-report-preview').disabled, true);
  app.ctx.tourPreviewTiming('noon');
  assert.equal(app.element('tour-report-preview').disabled, false);
  app.ctx.tourGoTo(1); app.ctx.tourSelectLegend('assigned');
  assert.match(app.element('tour-legend-detail').textContent, /Reserved for a test/);
  const html = vm.runInContext('TOUR_SLIDES.map(slide => slide.body()).join(" ")', app.ctx);
  assert.doesNotMatch(html, /midnight|verify your email|faintly heard|coordinator team has been notified/i);
  assert.match(html, /location arrow at the bottom of the map controls/);
  assert.equal(app.writes(), 0);
});

test('Escape, backdrop closing and focus wrapping work without trapping the user', () => {
  const app = tour(); app.element('tour-btn').focus(); app.ctx.openTour();
  app.ctx.tourBgClose({ target:app.element('tour-body') });
  assert.equal(app.element('tour-backdrop').classList.contains('open'), true);
  const first = app.element('close'), last = app.element('tour-next');
  app.element('tour-backdrop').querySelectorAll = () => [first,last];
  const keydown = app.document.handlers.keydown[0];
  let prevented = false;
  last.focus(); keydown({ key:'Tab', preventDefault(){ prevented = true; } });
  assert.equal(prevented, true); assert.equal(app.document.activeElement, first);
  keydown({ key:'Escape', preventDefault(){} });
  assert.equal(app.element('tour-backdrop').classList.contains('open'), false);
  assert.equal(app.document.activeElement.id, 'tour-btn');
});

test('Locate Me appears once on the map, the manual filter UI is removed, and orientation is a labeled dialog', () => {
  const html = read('index.html');
  assert.equal([...html.matchAll(/id="fab-locate"/g)].length,1);
  assert.match(html, /id="fab-locate" class="map-side-btn"[^>]+onclick="locateMe\(\)"/);
  const menu = html.slice(html.indexOf('<nav class="app-menu-nav"'),html.indexOf('<div class="app-menu-footer"'));
  assert.doesNotMatch(menu, /fab-locate|Locate Me/);
  assert.doesNotMatch(html, /id="filter-btn"|id="filter-panel"/);
  assert.match(html, /role="dialog" aria-modal="true" aria-labelledby="tour-label"/);
});

function locationApp({ motionPermission } = {}){
  const ui = dom(), watches = [], cleared = [], alerts = [], layers = [], listeners = [], removed = [];
  const mockMap = { setView(position,zoom){ this.position = position; this.zoom = zoom; }, removeLayer(layer){ removed.push(layer); } };
  function layer(){ const item = { addTo(){ layers.push(this); return this; }, setLatLng(){}, setIcon(){}, setRadius(){} }; return item; }
  const ctx = vm.createContext({ document:ui.document, innerHeight:800, CertTestPeriod:period,
    addEventListener(name,fn,capture){ listeners.push({ name,fn,capture }); },
    removeEventListener(name,fn,capture){ removed.push({ name,fn,capture }); },
    location:{ protocol:'https:' }, alert:message => alerts.push(message),
    navigator:{ geolocation:{ watchPosition(success,error){ watches.push({ success,error }); return watches.length; }, clearWatch:id => cleared.push(id) } },
    L:{ divIcon:options => options, marker:layer, circle:layer }, mockMap,
  });
  ctx.window = ctx;
  if(motionPermission) ctx.DeviceOrientationEvent = { requestPermission:motionPermission };
  vm.runInContext(read('assets/js/00-config-state-filters.js'),ctx);
  vm.runInContext(read('assets/js/03-popups-reports-location.js'),ctx);
  vm.runInContext('map = mockMap;',ctx);
  ui.element('fab-locate').innerHTML = '<svg>location arrow</svg>';
  return { ...ui, ctx, watches, cleared, alerts, layers, listeners, removed, mockMap };
}
const position = { coords:{ latitude:33.1, longitude:-96.8, accuracy:8, heading:null } };

test('location map button preserves its icon, reflects GPS state, centers the map and toggles off', () => {
  const app = locationApp(), button = app.element('fab-locate');
  app.ctx.locateMe();
  assert.equal(button.classList.contains('locating'),true);
  assert.equal(button.attributes['aria-busy'],'true');
  app.watches[0].success(position);
  assert.equal(button.classList.contains('located'),true);
  assert.equal(button.attributes['aria-pressed'],'true');
  assert.equal(button.innerHTML,'<svg>location arrow</svg>');
  assert.equal(app.mockMap.zoom,15);
  assert.equal(app.layers.length,2);
  app.ctx.locateMe();
  assert.deepEqual(app.cleared,[1]);
  assert.equal(button.attributes['aria-pressed'],'false');
  assert.equal(button.attributes['aria-label'],'Locate Me');
  const compassRemovals = app.removed.filter(item => item.name?.startsWith('deviceorientation'));
  assert.equal(compassRemovals.length,2);
  assert.ok(compassRemovals.every(item => item.capture === true));
  app.watches[0].success(position);
  assert.equal(app.layers.length,2);
  assert.equal(button.classList.contains('located'),false);
});

test('denied location permission clears the waiting state and allows retry', () => {
  const app = locationApp(); app.ctx.locateMe(); app.watches[0].error({ code:1 });
  assert.match(app.alerts[0], /permission was denied/);
  assert.equal(app.element('fab-locate').attributes['aria-busy'],'false');
  assert.equal(app.element('fab-locate').classList.contains('locating'),false);
  assert.deepEqual(app.cleared,[1]);
  app.ctx.locateMe();
  assert.equal(app.watches.length,2);
});

test('late motion permission cannot restart compass tracking after the user turns location off', async () => {
  let grant;
  const app = locationApp({ motionPermission:() => new Promise(resolve => { grant = resolve; }) });
  app.ctx.locateMe(); app.ctx.locateMe(); grant('granted');
  await Promise.resolve(); await Promise.resolve();
  assert.equal(app.listeners.filter(item => item.name?.startsWith('deviceorientation')).length,0);
});

test('Report View remains usable after manual filter controls are removed', () => {
  const app = locationApp();
  vm.runInContext('map = null;',app.ctx);
  app.ctx.toggleReportView();
  app.ctx.toggleReportView();
});
