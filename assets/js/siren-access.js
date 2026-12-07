/* Permanent siren restrictions shared by the browser and server. */
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.CertSirenAccess = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function() {
  function isAdminOnlySiren(id) {
    return /^0*27$/.test(String(id ?? '').trim());
  }
  return { isAdminOnlySiren };
});
