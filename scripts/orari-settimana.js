/* Orari di apertura della settimana in corso di un emporio, come testo per i messaggi WhatsApp ({orari}).
   Fonti (le stesse della sezione Turni):
   - Turni → Orari (tabella orari_emporio): orari in cascata annuale → mensile → settimanale → giornaliero,
     con giorni chiusi e serali;
   - turni pianificati (tabella turni): se per un giorno il turno di mattina o pomeriggio è segnato "chiuso",
     quella mezza giornata non viene indicata.
   Periodo: da oggi a domenica; se mancano meno di 3 giorni, fino alla domenica successiva.
   Restituisce '' se per l'emporio non ci sono orari in Turni → Orari. */
(function () {
  const GG = ['dom', 'lun', 'mar', 'mer', 'gio', 'ven', 'sab'];
  const norm = s => String(s || '').trim().toLowerCase();
  const ora = t => { if (!t) return ''; const [h, m] = String(t).split(':'); return parseInt(h, 10) + (m && m !== '00' ? ':' + m : ''); };
  const due = n => String(n).padStart(2, '0');
  const cache = {};

  function lunedi(d) {
    const x = new Date(d); const g = x.getDay();
    x.setDate(x.getDate() - (g === 0 ? 6 : g - 1));
    return { anno: x.getFullYear(), mese: x.getMonth() + 1, giorno: x.getDate() };
  }
  // stessa logica di orCalcEffettivo in pages/turni/turni.html
  function effettivo(orari, d) {
    const anno = d.getFullYear(), mese = d.getMonth() + 1, giorno = d.getDate(), mon = lunedi(d);
    let r = null;
    const ann = orari.find(o => o.livello === 'annuale'); if (ann) r = ann;
    const men = orari.find(o => o.livello === 'mensile' && o.mese === mese); if (men) r = men;
    const set = orari.find(o => o.livello === 'settimanale' && o.anno === mon.anno && o.mese === mon.mese && o.giorno === mon.giorno); if (set) r = set;
    const gio = orari.find(o => o.livello === 'giornaliero' && o.anno === anno && o.mese === mese && o.giorno === giorno); if (gio) r = gio;
    return { r, gio };
  }

  async function testo(db, emporio) {
    const e = norm(emporio);
    if (!e || !db) return '';
    const oggi = new Date(); oggi.setHours(12, 0, 0, 0);
    const chiave = e + '|' + oggi.toDateString();
    if (cache[chiave] !== undefined) return cache[chiave];

    const dow = oggi.getDay();
    let n = dow === 0 ? 1 : 8 - dow;   // giorni fino a domenica compresa
    if (n < 3) n += 7;
    const giorni = Array.from({ length: n }, (_, i) => { const d = new Date(oggi); d.setDate(d.getDate() + i); return d; });
    const anni = [...new Set(giorni.map(d => d.getFullYear()))];
    const mesi = [...new Set(giorni.map(d => d.getMonth() + 1))];

    let orari = [], turni = [];
    try {
      const [ro, rt] = await Promise.all([
        db.from('orari_emporio').select('*').ilike('emporio_id', emporio.trim()),
        db.from('turni').select('anno,mese,giorno,turno,aperto').ilike('emporio', emporio.trim()).in('anno', anni).in('mese', mesi),
      ]);
      orari = ro.data || []; turni = rt.data || [];
    } catch (_) { return ''; }
    if (!orari.length) { cache[chiave] = ''; return ''; }

    const delGiorno = d => turni.filter(t => t.anno === d.getFullYear() && t.mese === d.getMonth() + 1 && t.giorno === d.getDate());
    // se i turni del periodo sono pianificati, è aperta solo la mezza giornata con il turno "aperto"
    // (i giorni senza turni, es. le domeniche, sono chiusi); se non c'è nessun turno valgono solo gli orari
    const turniPianificati = giorni.some(d => delGiorno(d).length);
    const righe = giorni.map(d => {
      const etichetta = `${GG[d.getDay()]} ${due(d.getDate())}/${due(d.getMonth() + 1)}`;
      const { r, gio } = effettivo(orari, d);
      if (!r || r.giorno_chiuso) return `${etichetta}: chiuso`;
      const tg = delGiorno(d);
      const turnoAperto = nome => { if (!turniPianificati) return true; const t = tg.find(x => x.turno === nome); return !!t && t.aperto !== false; };
      const fasce = [];
      if (r.mattina_apertura && r.mattina_chiusura && turnoAperto('mattina')) fasce.push(`${ora(r.mattina_apertura)}-${ora(r.mattina_chiusura)}`);
      if (r.pomeriggio_apertura && r.pomeriggio_chiusura && turnoAperto('pomeriggio')) fasce.push(`${ora(r.pomeriggio_apertura)}-${ora(r.pomeriggio_chiusura)}`);
      if (gio && gio.sera_apertura && gio.sera_chiusura) fasce.push(`${ora(gio.sera_apertura)}-${ora(gio.sera_chiusura)}`);
      return `${etichetta}: ${fasce.length ? fasce.join(' e ') : 'chiuso'}`;
    });
    const out = '\n' + righe.join('\n');
    cache[chiave] = out;
    return out;
  }

  // sostituisce {orari} nel testo; se gli orari non sono configurati avvisa chi invia
  async function compila(db, msg, emporio) {
    if (!/\{orari\}/i.test(msg || '')) return msg;
    const t = await testo(db, emporio);
    if (!t) alert(`Gli orari di ${emporio || 'questo emporio'} non sono impostati in Turni → Orari.\n\nNel messaggio WhatsApp scrivili a mano prima di inviare.`);
    return msg.replace(/\{orari\}/gi, t || '[orari]');
  }

  window.M361Orari = { testo, compila };
})();
