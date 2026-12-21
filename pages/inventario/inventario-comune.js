// inventario-comune.js — funzioni condivise dalle pagine Inventario (elenco e conteggio)
const INV_SUPA_KEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhzYWx5bnZ4YXp4cXRtc3ZqcnpjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc3MjQ3MjcsImV4cCI6MjA5MzMwMDcyN30.JW4nsMrrfuI8BTg4bn2v74seVJ-_prfxZ1PQp5T18a8';
(function () {
  const db = supabase.createClient('https://hsalynvxazxqtmsvjrzc.supabase.co', INV_SUPA_KEY);
  const EMPORI = ['Cremona', 'Casalmaggiore', 'Viadana', 'Reggio Emilia', 'Mantova U.', 'Mantova D.'];
  const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const norm = e => String(e || '').trim().toLowerCase();
  const INV = {
    db, EMPORI, esc,
    utente: null, nome: '', emporio: '', isAdmin: false, isResp: false,
    data: iso => iso ? new Date(iso).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric' }) : '',
    ora: iso => iso ? new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '',
    dataOra: iso => iso ? new Date(iso).toLocaleDateString('it-IT', { day: '2-digit', month: '2-digit' }) + ' ' + new Date(iso).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit' }) : '',
    num: q => { const n = parseFloat(q) || 0; return n % 1 === 0 ? String(n) : String(parseFloat(n.toFixed(3))).replace('.', ','); },
    // emporio dell'utente normalizzato sulle etichette usate dagli inventari
    empNorm(e) {
      const x = norm(e);
      if (x.startsWith('mantova')) return x.includes('d.') || x.endsWith(' d') ? 'Mantova D.' : 'Mantova U.';
      return EMPORI.find(v => norm(v) === x) || (e || '');
    },
    // Accesso a Supabase scaduto (es. pagina aperta da ore): senza sessione valida il database
    // rifiuta i salvataggi con "row-level security". Si torna al login e poi su questa pagina.
    vaiAlLogin(msg) {
      try { sessionStorage.setItem('m361_return_url', location.pathname + location.search + location.hash); } catch (_) {}
      if (msg) alert(msg);
      location.replace('/login.html');
    },
    async sessioneValida() {
      try { const { data } = await db.auth.getSession(); return !!(data && data.session); } catch (_) { return false; }
    },
    // da usare sugli errori dei salvataggi: true se era un problema di accesso (e reindirizza al login)
    erroreAccesso(error) {
      const m = String((error && error.message) || error || '');
      if (!/row-level security|JWT|not authenticated|permission denied/i.test(m)) return false;
      INV.vaiAlLogin('La sessione è scaduta: rientra con le tue credenziali e riprova. Ti riporto alla pagina di accesso.');
      return true;
    },
    async caricaUtente() {
      let u = null;
      try { u = JSON.parse(sessionStorage.getItem('m361_impersonate') || 'null') || JSON.parse(localStorage.getItem('m361_user') || 'null'); } catch (_) {}
      if (!u) { location.replace('/login.html'); return; }
      if (!sessionStorage.getItem('m361_impersonate') && !(await INV.sessioneValida())) {
        INV.vaiAlLogin('La sessione è scaduta: rientra con le tue credenziali.'); return;
      }
      // quando si torna sulla pagina dopo un po', rinnova l'accesso prima di salvare
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') INV.sessioneValida(); });
      INV.utente = u;
      INV.nome = [u.nome, u.cognome].filter(Boolean).join(' ').trim() || u.nome || '';
      INV.emporio = INV.empNorm(u.emporio);
      // dati aggiornati dal database (ruolo e responsabile inventario)
      if (u.id) {
        const { data } = await db.from('operatori').select('nome,emporio,ruolo,is_resp_inventario').eq('id', u.id).maybeSingle();
        if (data) { INV.nome = data.nome || INV.nome; INV.emporio = INV.empNorm(data.emporio); INV.isResp = !!data.is_resp_inventario; INV.ruolo = data.ruolo; }
      }
      const imp = !!sessionStorage.getItem('m361_impersonate');
      if (imp) INV.isAdmin = String(INV.ruolo || u.ruolo || '').toLowerCase() === 'admin';
      else { try { const { data } = await db.rpc('is_admin_user'); INV.isAdmin = data === true; } catch (_) {} }
    },
    // il responsabile inventario gestisce solo il proprio emporio; l'admin tutti
    puoGestire(emporio) { return INV.isAdmin || (INV.isResp && norm(emporio) === norm(INV.emporio)); },
    // legge tutte le righe a blocchi da 1000 (Supabase ne restituisce al massimo 1000 per volta)
    async tutte(crea) {
      const out = [];
      for (let o = 0; ; o += 1000) {
        const { data, error } = await crea().range(o, o + 999);
        if (error) return { data: out.length ? out : null, error };
        out.push(...(data || []));
        if (!data || data.length < 1000) break;
      }
      return { data: out, error: null };
    },
    puoContare(emporio) { return INV.isAdmin || norm(emporio) === norm(INV.emporio); },
  };
  window.INV = INV;
})();
