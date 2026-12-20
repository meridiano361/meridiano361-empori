// auth-fetch.js — le chiamate alle funzioni di invio notifiche/accessi partono con l'accesso
// dell'operatore collegato (non con la chiave pubblica dell'app), così le funzioni possono
// rifiutare chi non è collegato. Se nessuno è collegato la chiamata resta invariata.
(function () {
  'use strict';
  var PROTETTE = /\/functions\/v1\/(send-notification|invite-user)(\?|$)/;
  function tokenSessione() {
    try {
      for (var i = 0; i < localStorage.length; i++) {
        var k = localStorage.key(i);
        if (!/^sb-.*-auth-token$/.test(k)) continue;
        var v = JSON.parse(localStorage.getItem(k) || 'null');
        var s = v && (v.access_token ? v : v.currentSession);
        if (s && s.access_token && (!s.expires_at || s.expires_at * 1000 > Date.now() + 30000)) return s.access_token;
      }
    } catch (e) {}
    return null;
  }
  var _fetch = window.fetch;
  window.fetch = function (input, init) {
    try {
      var url = typeof input === 'string' ? input : (input && input.url) || '';
      if (PROTETTE.test(url)) {
        var tok = tokenSessione();
        if (tok) {
          init = init || {};
          var h = new Headers(init.headers || (typeof input !== 'string' && input.headers) || {});
          h.set('Authorization', 'Bearer ' + tok);
          init.headers = h;
        }
      }
    } catch (e) {}
    return _fetch.call(this, input, init);
  };
})();
