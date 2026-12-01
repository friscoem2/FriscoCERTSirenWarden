/* Captured at page start; instructions open only after an explicit menu tap. */
(() => {
  const CONFIG = {
    labels:{
      ios:'iPhone / iPad',android:'Android',safari:'Safari',chrome:'Chrome',edge:'Edge',firefox:'Firefox',
      opera:'Opera','opera-gx':'Opera GX','opera-mini':'Opera Mini',samsung:'Samsung Internet',
      duckduckgo:'DuckDuckGo','in-app':'Built-in browser',unknown:'Your browser',other:'Your browser',
    },
    intro:'Keep the Siren Map one tap away on your Home Screen.',
    safariHelp:'Don\'t see Add to Home Screen? Scroll to the bottom of the share menu, tap <strong>Edit Actions</strong>, and add it.',
    iosFallback:'Still don\'t see it? You may be in an app\'s built-in browser. Open this page in <strong>Safari</strong> and try again.',
    iosSignIn:'When you open the app from your Home Screen, you may need to sign in once more.',
    install:'Install app',manual:'Or do it manually',copy:'Copy link',copied:'Copied!',
    copyFallback:'Select and copy this link, then paste it in your browser.',
    installed:'The app is installed. Look for Siren Map on your Home Screen.',
    accepted:'Installation requested. Follow your browser\'s confirmation to finish.',
    dismissed:'No problem. You can use the manual steps or try again from the menu.',
    unavailable:'Your browser could not start installation. Use the manual steps below.',
    'ios:safari-new':{ steps:[
      'Tap the <strong>•••</strong> button next to the address bar, then tap <strong>Share</strong>. (If you already see the Share button, tap it.)',
      'Scroll down and tap <strong>Add to Home Screen</strong>.',
      'Leave <strong>Open as Web App</strong> on, then tap <strong>Add</strong>.',
    ] },
    'ios:safari':{ steps:[
      'Tap the <strong>Share</strong> button (square with an up arrow) in the toolbar.',
      'Scroll down and tap <strong>Add to Home Screen</strong>.',
      'Tap <strong>Add</strong>.',
    ] },
    'ios:chrome':{ steps:['Tap the <strong>Share</strong> icon in the address bar (top right).','Tap <strong>Add to Home Screen</strong>.','Tap <strong>Add</strong>.'] },
    'ios:edge':{ steps:['Open the <strong>⋯</strong> menu and tap <strong>Share</strong>.','Tap <strong>Add to Home Screen</strong>.','Tap <strong>Add</strong>.'] },
    'ios:firefox':{ steps:['Tap the menu button (<strong>•••</strong>).','Tap <strong>Add to Home Screen</strong>.','Tap <strong>Add</strong>.'] },
    'ios:duckduckgo':{ steps:['Open the browser\'s <strong>Share</strong> menu.','Tap <strong>Add to Home Screen</strong>.','Tap <strong>Add</strong>.'] },
    'ios:open-safari':{ copy:true,message:'This browser can\'t add sites to your Home Screen. Copy the link, open <strong>Safari</strong>, paste it, then follow the steps there.' },
    'ios:in-app':{ copy:true,message:'You\'re viewing this inside another app. Tap <strong>•••</strong> or the compass icon and choose <strong>Open in Safari</strong> (or <strong>Open in browser</strong>), then follow the steps there.' },
    'android:chrome':{ steps:['Tap <strong>⋮</strong> (top right).','Tap <strong>Add to Home screen</strong> (or <strong>Install and create shortcut</strong> on newer versions).','Tap <strong>Install</strong>.'] },
    'android:edge':{ steps:['Tap the <strong>⋯</strong> menu.','Tap <strong>Add to phone</strong> or <strong>Add to Home screen</strong>.','Tap <strong>Install</strong>.'] },
    'android:samsung':{ steps:['Tap the <strong>≡</strong> menu.','Tap <strong>Add page to</strong>.','Tap <strong>Home screen</strong>.'] },
    'android:firefox':{ steps:['Tap <strong>⋮</strong>.','Tap <strong>Add app to Home screen</strong> (some versions say <strong>Install</strong> or <strong>Add to Home screen</strong>).','Confirm.'] },
    'android:opera':{ steps:['Tap the Opera menu (<strong>⋮</strong>).','Tap <strong>Add to…</strong>.','Tap <strong>Home screen</strong>.'] },
    'android:opera-gx':{ steps:['Open the browser menu.','Tap <strong>Add to Home screen</strong>.','Confirm.'] },
    'android:opera-mini':{ steps:['Tap <strong>⋮</strong>.','Tap <strong>Add to home screen</strong>.','Tap <strong>Add</strong>.'] },
    'android:in-app':{ copy:true,message:'You\'re viewing this inside another app. Tap <strong>⋮</strong> and choose <strong>Open in Chrome</strong> (or <strong>Open in browser</strong>), then follow the steps there.' },
    'android:unknown':{ message:'Open your browser\'s menu and choose <strong>Add to Home screen</strong> or <strong>Install</strong>. If you don\'t see it, open this page in <strong>Chrome</strong>.' },
  };
  let deferredInstallPrompt = null;
  let installed = false;
  let installing = false;
  let returnFocus = null;
  let savedInert = [];
  let viewVersion = 0;
  const get = id => document.getElementById(id);
  const context = () => CertInstall.detectInstallContext(navigator,window);
  function eligible(){
    const ctx = context();
    return Boolean(window.currentUserProfile) && ['ios','android'].includes(ctx.os) && !ctx.standalone && !installed;
  }
  function instructionFor(ctx){
    if(ctx.os === 'ios' && ctx.browser === 'safari' && ctx.iosMajor >= 26) return CONFIG['ios:safari-new'];
    if(ctx.os === 'ios' && ['opera','opera-gx','opera-mini','unknown'].includes(ctx.browser)) return CONFIG['ios:open-safari'];
    return CONFIG[ctx.os+':'+ctx.browser] || CONFIG[ctx.os+':unknown'];
  }
  function refreshAppShortcutMenu(){
    const button = get('app-shortcut-button');
    if(button) button.hidden = !eligible();
    if(!eligible() && get('app-shortcut-backdrop') && !get('app-shortcut-backdrop').hidden) closeAppShortcut(false);
  }
  function renderInstructions(){
    const ctx = context(),card = instructionFor(ctx);
    if(!card) return;
    const nativeInstall = ctx.os === 'android' && Boolean(deferredInstallPrompt);
    get('app-shortcut-device').textContent = (CONFIG.labels[ctx.os] || '')+' · '+(CONFIG.labels[ctx.browser] || CONFIG.labels.unknown);
    get('app-shortcut-intro').textContent = CONFIG.intro;
    const steps = card.steps ? '<ol class="app-shortcut-steps">'+card.steps.map(step => '<li>'+step+'</li>').join('')+'</ol>' : '<p class="app-shortcut-message">'+card.message+'</p>';
    const manual = nativeInstall ? '<details><summary>'+CONFIG.manual+'</summary>'+steps+'</details>' : steps;
    const iosNotes = ctx.os === 'ios'
      ? (ctx.browser === 'safari' ? '<p class="app-shortcut-note">'+CONFIG.safariHelp+'</p>' : '')+
        (!card.copy ? '<p class="app-shortcut-note">'+CONFIG.iosFallback+'</p>' : '')+
        '<p class="app-shortcut-note">'+CONFIG.iosSignIn+'</p>' : '';
    get('app-shortcut-instructions').innerHTML =
      (nativeInstall ? '<button id="app-shortcut-install" class="app-shortcut-install" type="button" onclick="triggerShortcutInstall()">'+CONFIG.install+'</button>' : '')+
      manual+iosNotes+
      (card.copy ? '<button class="app-shortcut-copy" type="button" onclick="copyShortcutLink()">'+CONFIG.copy+'</button><input id="app-shortcut-link" aria-label="Siren Map link to copy" type="text" readonly hidden>' : '');
  }
  function openAppShortcut(){
    if(!eligible() || !get('app-shortcut-backdrop').hidden) return;
    viewVersion++;
    returnFocus = get('app-menu-button') || document.activeElement;
    if(typeof closeAppMenu === 'function') closeAppMenu(false);
    savedInert = ['app','app-menu-backdrop','native-form-modal','member-profile-panel','tour-backdrop'].map(id => {
      const node = get(id); if(!node) return null; const was = node.inert; node.inert = true; return [node,was];
    }).filter(Boolean);
    const panel = get('app-shortcut-backdrop');
    panel.hidden = false;panel.setAttribute('aria-hidden','false');
    get('app-shortcut-status').textContent = '';
    renderInstructions();
    get('app-shortcut-close').focus();
  }
  function closeAppShortcut(restoreFocus = true){
    const panel = get('app-shortcut-backdrop');
    if(!panel || panel.hidden) return;
    viewVersion++;
    panel.hidden = true;panel.setAttribute('aria-hidden','true');
    savedInert.forEach(([node,was]) => { node.inert = was; });savedInert = [];
    if(!window.currentUserProfile || get('kill-screen')?.classList.contains('visible')) get('app').inert = true;
    if(restoreFocus){
      const target = returnFocus?.isConnected && returnFocus.getClientRects().length && !returnFocus.closest?.('[inert]') ? returnFocus : get('app-menu-button');
      target?.focus();
    }
    returnFocus = null;
  }
  async function triggerShortcutInstall(){
    if(installing || !eligible() || context().os !== 'android' || !deferredInstallPrompt) return;
    const event = deferredInstallPrompt,version = viewVersion;
    deferredInstallPrompt = null;installing = true;
    const button = get('app-shortcut-install');if(button) button.disabled = true;
    try {
      await event.prompt();
      const choice = await event.userChoice;
      if(version === viewVersion && eligible()){
        renderInstructions();
        get('app-shortcut-status').textContent = choice.outcome === 'accepted' ? CONFIG.accepted : CONFIG.dismissed;
      }
    } catch {
      if(version === viewVersion && eligible()){
        renderInstructions();get('app-shortcut-status').textContent = CONFIG.unavailable;
      }
    } finally { installing = false; }
  }
  async function copyShortcutLink(){
    const version = viewVersion,url = location.origin;
    try {
      await navigator.clipboard.writeText(url);
      if(version === viewVersion) get('app-shortcut-status').textContent = CONFIG.copied;
    } catch {
      if(version !== viewVersion) return;
      const input = get('app-shortcut-link');
      if(input){ input.hidden = false;input.value = url;input.focus();input.select(); }
      get('app-shortcut-status').textContent = CONFIG.copyFallback;
    }
  }
  window.addEventListener('beforeinstallprompt',event => {
    if(context().os !== 'android' || context().standalone || installed) return;
    event.preventDefault();deferredInstallPrompt = event;
    if(get('app-shortcut-backdrop') && !get('app-shortcut-backdrop').hidden) renderInstructions();
  });
  window.addEventListener('appinstalled',() => {
    installed = true;deferredInstallPrompt = null;refreshAppShortcutMenu();
  });
  const mode = window.matchMedia?.('(display-mode: standalone)');
  if(mode?.addEventListener) mode.addEventListener('change',refreshAppShortcutMenu);
  else mode?.addListener?.(refreshAppShortcutMenu);
  window.addEventListener('cert:user-ready',refreshAppShortcutMenu);
  window.addEventListener('DOMContentLoaded',refreshAppShortcutMenu);
  document.addEventListener('keydown',event => {
    const panel = get('app-shortcut-backdrop');
    if(!panel || panel.hidden) return;
    if(event.key === 'Escape'){ event.preventDefault();closeAppShortcut(); }
    if(event.key === 'Tab'){
      const controls = Array.from(panel.querySelectorAll('button:not([disabled]), summary, input:not([hidden])')).filter(node => node.getClientRects().length);
      const first = controls[0],last = controls[controls.length-1];
      if(event.shiftKey && document.activeElement === first){ event.preventDefault();last?.focus(); }
      else if(!event.shiftKey && document.activeElement === last){ event.preventDefault();first?.focus(); }
    }
  });
  window.openAppShortcut = openAppShortcut;
  window.closeAppShortcut = closeAppShortcut;
  window.triggerShortcutInstall = triggerShortcutInstall;
  window.copyShortcutLink = copyShortcutLink;
  window.refreshAppShortcutMenu = refreshAppShortcutMenu;
})();
