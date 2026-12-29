// Vercel serverless: trova la pagina dello shop online (shop.meridiano361.it) di un prodotto.
// GET /api/shop-prodotto?q=<barcode oppure codice articolo>
// - barcode (8-14 cifre): si cerca in prodotti_catalogo il codice articolo corrispondente
// - codice articolo (es. CTM0000038300, oppure codice corto 383): usato come SKU
// Lo SKU viene cercato con la ricerca dello shop (Shopify) e verificato sulle varianti del prodotto.
// Risposta: { found, url, titolo, immagine, codice, descrizione }
'use strict';

const { createClient } = require('@supabase/supabase-js');

const SBURL = 'https://hsalynvxazxqtmsvjrzc.supabase.co';
const SBKEY = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhzYWx5bnZ4YXp4cXRtc3ZqcnpjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc3MjQ3MjcsImV4cCI6MjA5MzMwMDcyN30.JW4nsMrrfuI8BTg4bn2v74seVJ-_prfxZ1PQp5T18a8';
// Shop in cui cercare, in ordine: prima il nostro, poi on-earth.it
const SHOPS = [
  { url: 'https://shop.meridiano361.it', nome: 'shop.meridiano361.it' },
  { url: 'https://on-earth.it',          nome: 'on-earth.it' },
];

// Codice corto Altromercato (es. 383) -> codici CTM possibili (listino 0 alimentari, 1 cosmesi)
function ctmDaCorto(n) {
  const p = String(n).padStart(7, '0');
  return ['CTM0' + p + '00', 'CTM1' + p + '00'];
}

// Varianti di un barcode (EAN-13 con/senza zero iniziale, UPC-A)
function variantiBarcode(b) {
  const out = new Set([b]);
  const senzaZeri = b.replace(/^0+/, '');
  out.add(senzaZeri);
  if (senzaZeri.length < 13) out.add(senzaZeri.padStart(13, '0'));
  if (senzaZeri.length < 12) out.add(senzaZeri.padStart(12, '0'));
  return [...out].filter(Boolean);
}

async function cercaNelloShop(SHOP, sku) {
  const u = `${SHOP}/search/suggest.json?q=${encodeURIComponent(sku)}&resources[type]=product&resources[limit]=10`;
  const r = await fetch(u, { headers: { Accept: 'application/json' } });
  if (!r.ok) return null;
  const j = await r.json();
  const prodotti = j?.resources?.results?.products || [];
  const skuN = sku.toUpperCase();
  for (const p of prodotti) {
    if (!p.handle) continue;
    // verifica che lo SKU sia davvero quello di una variante del prodotto
    const pr = await fetch(`${SHOP}/products/${encodeURIComponent(p.handle)}.js`, { headers: { Accept: 'application/json' } });
    if (!pr.ok) continue;
    const pj = await pr.json();
    const ok = (pj.variants || []).some(v => String(v.sku || '').trim().toUpperCase() === skuN);
    if (ok) {
      return {
        url: `${SHOP}/products/${p.handle}`,
        titolo: pj.title || p.title || '',
        immagine: pj.featured_image ? (pj.featured_image.startsWith('//') ? 'https:' + pj.featured_image : pj.featured_image) : (p.image || ''),
      };
    }
  }
  return null;
}

function norm(s) {
  return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

async function cercaPerNome(shop, testo) {
  const u = `${shop.url}/search/suggest.json?q=${encodeURIComponent(testo)}&resources[type]=product&resources[limit]=10`;
  const r = await fetch(u, { headers: { Accept: 'application/json' } });
  if (!r.ok) return [];
  const j = await r.json();
  return (j?.resources?.results?.products || []).filter(p => p.handle).map(p => ({
    url: `${shop.url}/products/${p.handle}`,
    titolo: p.title || '',
    immagine: p.image || (p.featured_image && p.featured_image.url) || '',
    negozio: shop.nome,
  }));
}

module.exports = async function handler(req, res) {
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  const testo = String((req.query && req.query.q) || '').replace(/\s+/g, ' ').trim();
  const q = testo.replace(/\s+/g, '');
  if (!q || testo.length > 80) {
    res.statusCode = 400;
    return res.end(JSON.stringify({ found: false, errore: 'Codice mancante' }));
  }

  // ?siti=1: link al prodotto (codice articolo = SKU) su ENTRAMBI i siti, per l'anagrafica prodotti
  // Risposta: { m361: url|null, onearth: url|null }
  if (req.query && req.query.siti === '1') {
    const sku = q.toUpperCase();
    const [m361, onearth] = await Promise.all(SHOPS.map(s => cercaNelloShop(s.url, sku).catch(() => null)));
    return res.end(JSON.stringify({ m361: m361 ? m361.url : null, onearth: onearth ? onearth.url : null }));
  }

  // Ricerca per nome: testo con spazi oppure senza cifre (es. "caffè nicaragua", "mostarda")
  if (/\s/.test(testo) || !/\d/.test(testo)) {
    try {
      const liste = await Promise.all(SHOPS.map(s => cercaPerNome(s, testo).catch(() => [])));
      // La ricerca degli shop "corregge" le parole (civetta -> ciotola): teniamo solo i prodotti
      // il cui nome contiene davvero tutte le parole cercate (senza accenti, singolare/plurale).
      const parole = norm(testo).split(' ').filter(w => w.length >= 2).map(w => w.length > 4 ? w.slice(0, -1) : w);
      const pertinente = r => { const t = norm(r.titolo); return parole.every(w => t.includes(w)); };
      // Stesso prodotto su entrambi i siti: una sola scheda con tutti e due i link
      const perTitolo = new Map();
      for (const r of liste.flat().filter(pertinente)) {
        const k = norm(r.titolo);
        if (!perTitolo.has(k)) perTitolo.set(k, { titolo: r.titolo, immagine: r.immagine, siti: [] });
        const g = perTitolo.get(k);
        if (!g.immagine) g.immagine = r.immagine;
        if (!g.siti.some(s => s.negozio === r.negozio)) g.siti.push({ negozio: r.negozio, url: r.url });
      }
      const risultati = [...perTitolo.values()].slice(0, 15);
      return res.end(JSON.stringify({ found: risultati.length > 0, perNome: true, risultati }));
    } catch (e) {
      res.statusCode = 500;
      return res.end(JSON.stringify({ found: false, errore: 'Errore di ricerca' }));
    }
  }

  try {
    const sb = createClient(SBURL, SBKEY);
    let catalogo = [];
    let codici = [];

    if (/^\d{8,14}$/.test(q)) {
      // barcode -> codice articolo dal catalogo
      const { data } = await sb.from('prodotti_catalogo')
        .select('codice, descrizione, sito_url, sito_url_onearth, active')
        .in('barcode', variantiBarcode(q));
      catalogo = (data || []).sort((a, b) => (b.active === true) - (a.active === true));
      codici = catalogo.map(p => p.codice).filter(Boolean);
      // nessun prodotto in catalogo: proviamo comunque il barcode come SKU
      if (!codici.length) codici = [q];
    } else {
      const cod = q.toUpperCase();
      const candidati = /^\d{1,7}$/.test(cod) ? [cod, ...ctmDaCorto(cod)] : [cod];
      const { data } = await sb.from('prodotti_catalogo')
        .select('codice, descrizione, sito_url, sito_url_onearth, active')
        .in('codice', candidati);
      catalogo = data || [];
      codici = [...new Set([...catalogo.map(p => p.codice), ...candidati])];
    }

    for (const shop of SHOPS) {
      for (const sku of codici) {
        let trovato = null;
        try { trovato = await cercaNelloShop(shop.url, sku); } catch (_) {}
        if (trovato) {
          const c = catalogo.find(p => p.codice === sku) || {};
          return res.end(JSON.stringify({ found: true, ...trovato, negozio: shop.nome, codice: sku, descrizione: c.descrizione || '' }));
        }
      }
    }

    // non trovato con la ricerca: se il catalogo ha già il link allo shop (rilevato in automatico), usiamo quello
    for (const p of catalogo) {
      for (const link of [p.sito_url, p.sito_url_onearth]) {
        const shop = link && SHOPS.find(s => link.includes(s.nome));
        if (shop) return res.end(JSON.stringify({ found: true, url: link.split('?')[0], titolo: p.descrizione || '', immagine: '', negozio: shop.nome, codice: p.codice, descrizione: p.descrizione || '' }));
      }
    }

    const c = catalogo[0] || {};
    return res.end(JSON.stringify({ found: false, codice: c.codice || (codici[0] !== q ? codici[0] : ''), descrizione: c.descrizione || '' }));
  } catch (e) {
    res.statusCode = 500;
    return res.end(JSON.stringify({ found: false, errore: 'Errore di ricerca' }));
  }
};
