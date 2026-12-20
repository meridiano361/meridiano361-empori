// stato-pagina.js — quando si preme "Aggiorna" (ricarica) si resta dov'eri:
// sezione/scheda aperta, filtri, ricerca, ordinamento, pagina della lista e posizione di scorrimento.
// Funziona su tutte le pagine; le pagine con viste interne possono registrare
//   window.m361Stato = { get(){ return {...} }, set(obj){ ... } }
// per salvare/ripristinare la propria vista (es. sezione aperta).
(function () {
  'use strict';
  var KEY = 'm361_stato:' + location.pathname + location.search;
  // campi "di filtro": id che contengono queste parole (mai campi di moduli/modali di modifica)
  var RE_FILTRO = /(search|cerca|filt|filter|sort|ordina|^prod-all-|pag-size)/i;
  var ESCLUDI = '[id^="modal"],[class*="modal"],[class*="overlay"],dialog,.panel-edit,#client-panel';

  function campiFiltro() {
    return Array.prototype.filter.call(document.querySelectorAll('input[id],select[id]'), function (el) {
      if (!RE_FILTRO.test(el.id)) return false;
      var t = (el.type || '').toLowerCase();
      if (t === 'password' || t === 'hidden' || t === 'file') return false;
      return !el.closest(ESCLUDI);
    });
  }

  function salva() {
    try {
      var stato = { y: window.scrollY, campi: {}, extra: null, ts: Date.now() };
      campiFiltro().forEach(function (el) {
        stato.campi[el.id] = (el.type === 'checkbox' || el.type === 'radio') ? !!el.checked : el.value;
      });
      if (window.m361Stato && typeof window.m361Stato.get === 'function') {
        try { stato.extra = window.m361Stato.get(); } catch (e) {}
      }
      sessionStorage.setItem(KEY, JSON.stringify(stato));
    } catch (e) {}
  }
  window.addEventListener('pagehide', salva);
  window.addEventListener('beforeunload', salva);

  // Ripristina solo dopo una ricarica (non quando si arriva da un'altra pagina)
  var nav = (performance.getEntriesByType && performance.getEntriesByType('navigation')[0]) || null;
  var isReload = nav ? nav.type === 'reload' : (performance.navigation && performance.navigation.type === 1);
  if (!isReload) return;
  var stato;
  try { stato = JSON.parse(sessionStorage.getItem(KEY) || 'null'); } catch (e) { stato = null; }
  if (!stato || Date.now() - (stato.ts || 0) > 12 * 3600 * 1000) return;

  var toccati = {};          // campi modificati a mano dopo il caricamento: non riscriverli
  var finito = false;
  ['input', 'change'].forEach(function (ev) {
    document.addEventListener(ev, function (e) { if (e.isTrusted && e.target && e.target.id) toccati[e.target.id] = true; }, true);
  });

  function applicaCampi() {
    var cambiato = false;
    Object.keys(stato.campi || {}).forEach(function (id) {
      if (toccati[id]) return;
      var el = document.getElementById(id);
      if (!el) return;
      var v = stato.campi[id];
      if (el.type === 'checkbox' || el.type === 'radio') {
        if (el.checked !== v) { el.checked = v; cambiato = true; el.dispatchEvent(new Event('change', { bubbles: true })); }
      } else if (String(el.value) !== String(v)) {
        if (el.tagName === 'SELECT' && !Array.prototype.some.call(el.options, function (o) { return o.value === String(v); })) return; // opzioni non ancora caricate
        el.value = v; cambiato = true;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }
    });
    return cambiato;
  }

  function avvia() {
    if (stato.extra && window.m361Stato && typeof window.m361Stato.set === 'function') {
      try { window.m361Stato.set(stato.extra); } catch (e) { console.warn('m361Stato.set', e); }
    }
    // i dati arrivano in ritardo e alcune pagine azzerano i filtri dopo il caricamento:
    // ri-applica per qualche secondo finché i valori restano quelli salvati
    var giri = 0, stabili = 0;
    var t = setInterval(function () {
      giri++;
      var c = applicaCampi();
      stabili = c ? 0 : stabili + 1;
      if (window.m361Stato && typeof window.m361Stato.dopo === 'function' && stabili === 2) {
        try { window.m361Stato.dopo(stato.extra); } catch (e) {}
      }
      if (stabili >= 4 && giri > 6 || giri > 40) {   // ~2-12 s
        clearInterval(t); finito = true;
        if (stato.y > 0) window.scrollTo(0, stato.y);
      }
    }, 300);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { setTimeout(avvia, 50); });
  else setTimeout(avvia, 50);
})();
