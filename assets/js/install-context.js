(function(root,factory){
  const api=factory();
  if(typeof module === 'object' && module.exports) module.exports=api;
  else root.CertInstall=api;
})(typeof globalThis !== 'undefined' ? globalThis : this,function(){
function detectInstallContext(nav = navigator, win = window) {
  const ua = nav.userAgent || '';
  const has = (re) => re.test(ua);

  const standalone =
    (win.matchMedia && win.matchMedia('(display-mode: standalone)').matches) ||
    nav.standalone === true;

  // iPadOS 13+ Safari sends a Mac UA; touch support gives it away.
  const isIPadAsMac = has(/Macintosh/) && (nav.maxTouchPoints || 0) > 1;
  const isIOS = has(/iPhone|iPad|iPod/) || isIPadAsMac;
  const isAndroid = !isIOS && has(/Android/);

  const ctx = { os: 'desktop', browser: 'other', iosMajor: null, standalone };

  if (isIOS) {
    ctx.os = 'ios';
    // Order matters: every iOS browser UA also contains "Safari".
    if (has(/FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Snapchat|musical_ly|BytedanceWebview|GSA\//)) ctx.browser = 'in-app';
    else if (has(/CriOS\//)) ctx.browser = 'chrome';
    else if (has(/EdgiOS\//)) ctx.browser = 'edge';
    else if (has(/FxiOS\//)) ctx.browser = 'firefox';
    else if (has(/OPX\//)) ctx.browser = 'opera-gx';
    else if (has(/OPT\//)) ctx.browser = 'opera';
    else if (has(/OPiOS\//)) ctx.browser = 'opera-mini';
    else if (has(/Ddg\//)) ctx.browser = 'duckduckgo';
    else if (has(/Version\/\d+.*Safari\//)) {
      ctx.browser = 'safari';
      // iOS 26+ freezes the OS token (18_6 / 18_6_2 / 18_7); Version/ is the real major.
      const m = ua.match(/Version\/(\d+)/);
      ctx.iosMajor = m ? Number(m[1]) : null;
    } else ctx.browser = 'unknown';
  } else if (isAndroid) {
    ctx.os = 'android';
    if (has(/FBAN|FBAV|FB_IAB|Instagram|LinkedInApp|Snapchat|musical_ly|BytedanceWebview/)) ctx.browser = 'in-app';
    else if (has(/OPX\//)) ctx.browser = 'opera-gx';
    else if (has(/OPR\//) && has(/; wv\)/)) ctx.browser = 'opera-mini';
    else if (has(/OPR\//)) ctx.browser = 'opera';
    else if (has(/SamsungBrowser\//)) ctx.browser = 'samsung';
    else if (has(/Firefox\//)) ctx.browser = 'firefox';
    else if (has(/EdgA\//)) ctx.browser = 'edge';
    else if (has(/; wv\)/)) ctx.browser = 'in-app';
    else if (has(/Chrome\//)) ctx.browser = 'chrome';
    else ctx.browser = 'unknown';
  }
  return ctx;
}
  return { detectInstallContext };
});
