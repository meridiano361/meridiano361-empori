/* Orari di apertura della settimana in corso di un emporio, come testo per i messaggi WhatsApp ({orari}).
   Fonti (le stesse della sezione Turni):
   - Turni → Orari (tabella orari_emporio): orari in cascata annuale → mensile → settimanale → giornaliero,
     con giorni chiusi e serali;
   - turni pianificati (tabella turni): se per un giorno il turno di mattina o pomeriggio è segnato "chiuso",
     quella mezza giornata non viene indicata.
   Periodo: da oggi alla domenica della settimana prossima. I giorni di chiusura non vengono scritti;
   giorni consecutivi con lo stesso orario diventano una riga sola ("da martedì 22 a giovedì 24 dicembre dalle … alle …").
   Settimane senza turni pianificati: valgono solo gli orari, domenica chiusa.
   Restituisce '' se per l'emporio non ci sono orari in Turni → Orari. */
(function () {
  const GIORNI = ['domenica', 'lunedì', 'martedì', 'mercoledì', 'giovedì', 'venerdì', 'sabato'];
  const MESI = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
  const norm = s => String(s || '').trim().toLowerCase();
  // sempre con i minuti: 9:15, 13:00
  const ora = t => { if (!t) return ''; const [h, m] = String(t).split(':'); return parseInt(h, 10) + ':' + String(m || '00').padStart(2, '0'); };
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
    const n = (dow === 0 ? 1 : 8 - dow) + 7;   // da oggi alla domenica della settimana prossima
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
    // la pianificazione si guarda settimana per settimana (lunedì → domenica)
    const settimana = d => { const m = lunedi(d); return m.anno + '-' + m.mese + '-' + m.giorno; };
    const pianificate = new Set(giorni.filter(d => delGiorno(d).length).map(settimana));
    // orario di ogni giorno ('' = chiuso)
    const orarioDi = d => {
      const { r, gio } = effettivo(orari, d);
      if (!r || r.giorno_chiuso) return '';
      const tg = delGiorno(d), pian = pianificate.has(settimana(d));
      // settimana senza turni: si usano solo gli orari, domenica chiusa
      if (!pian && d.getDay() === 0) return '';
      const turnoAperto = nome => { if (!pian) return true; const t = tg.find(x => x.turno === nome); return !!t && t.aperto !== false; };
      const fasce = [];
      if (r.mattina_apertura && r.mattina_chiusura && turnoAperto('mattina')) fasce.push(`dalle ${ora(r.mattina_apertura)} alle ${ora(r.mattina_chiusura)}`);
      if (r.pomeriggio_apertura && r.pomeriggio_chiusura && turnoAperto('pomeriggio')) fasce.push(`dalle ${ora(r.pomeriggio_apertura)} alle ${ora(r.pomeriggio_chiusura)}`);
      if (gio && gio.sera_apertura && gio.sera_chiusura) fasce.push(`dalle ${ora(gio.sera_apertura)} alle ${ora(gio.sera_chiusura)}`);
      return fasce.join(' e ');
    };
    // giorni consecutivi con lo stesso orario → un'unica riga; i giorni di chiusura non si scrivono
    const gruppi = [];
    giorni.forEach(d => {
      const o = orarioDi(d);
      const ult = gruppi[gruppi.length - 1];
      if (!o) { if (ult) ult.chiuso = true; return; }
      if (ult && !ult.chiuso && ult.o === o) ult.a = d;
      else gruppi.push({ da: d, a: d, o });
    });
    const giornoTxt = (d, conMese) => `${GIORNI[d.getDay()]} ${d.getDate()}${conMese ? ' ' + MESI[d.getMonth()] : ''}`;
    const righe = gruppi.map(g => {
      if (g.da.getTime() === g.a.getTime()) return `${giornoTxt(g.da, true)} ${g.o}`;
      const stessoMese = g.da.getMonth() === g.a.getMonth();
      return `da ${giornoTxt(g.da, !stessoMese)} a ${giornoTxt(g.a, true)} ${g.o}`;
    });
    if (!righe.length) { cache[chiave] = ''; return ''; }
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
