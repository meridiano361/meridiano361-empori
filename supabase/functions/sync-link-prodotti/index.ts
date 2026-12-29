// Rileva in automatico i link ai prodotti su shop.meridiano361.it e on-earth.it
// e li scrive in anagrafica (prodotti_catalogo.sito_url / sito_url_onearth) abbinando codice articolo = SKU.
//
// Gira con pg_cron (m361-sync-link-prodotti) ogni 15 minuti:
// 1. legge le sitemap dei due siti (elenco prodotti + data ultima modifica)
// 2. legge gli SKU dei prodotti nuovi e ricontrolla gli altri ogni 14 giorni, a piccoli lotti (i siti limitano le richieste veloci)
// 3. aggiorna i link in anagrafica (funzione SQL aggiorna_link_prodotti)
// Param: ?max=N prodotti da leggere in questa esecuzione (default 120)
import { createClient } from "jsr:@supabase/supabase-js@2";

const SHOPS = [
  { id: "m361", base: "https://shop.meridiano361.it" },
  { id: "onearth", base: "https://on-earth.it" },
];
const BUDGET_MS = 110_000;   // resta sotto il limite di durata della funzione
const PAUSA_MS = 900;        // pausa tra una richiesta e l'altra
const RICONTROLLO_GIORNI = 14; // ogni prodotto viene ricontrollato (SKU cambiati) ogni 14 giorni
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o, null, 2), { status, headers: { "Content-Type": "application/json" } });

type Voce = { handle: string; url: string; lastmod: string | null };

async function leggiSitemap(base: string): Promise<Voce[] | null> {
  const r = await fetch(`${base}/sitemap.xml`);
  if (!r.ok) return null;
  const idx = await r.text();
  const maps = [...idx.matchAll(/<loc>([^<]*sitemap_products[^<]*)<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, "&"));
  if (!maps.length) return null;
  const out: Voce[] = [];
  for (const m of maps) {
    const rr = await fetch(m);
    if (!rr.ok) return null;          // sitemap incompleta: meglio non toccare niente
    const x = await rr.text();
    for (const u of x.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
      const loc = u[1].match(/<loc>([^<]*\/products\/([^<]+))<\/loc>/);
      if (!loc) continue;
      const lm = u[1].match(/<lastmod>([^<]+)<\/lastmod>/);
      out.push({ handle: loc[2], url: `${base}/products/${loc[2]}`, lastmod: lm ? lm[1] : null });
    }
    await sleep(300);
  }
  return out;
}

Deno.serve(async (req) => {
  const t0 = Date.now();
  const max = Number(new URL(req.url).searchParams.get("max") ?? "120");
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const log: string[] = [];

  // 1. Sitemap -> shop_prodotti (nuovi, modificati, rimossi)
  for (const s of SHOPS) {
    const voci = await leggiSitemap(s.base);
    if (!voci || voci.length < 50) { log.push(`${s.id}: sitemap non leggibile, salto`); continue; }

    const esistenti = new Map<string, string | null>();
    for (let from = 0; ; from += 1000) {
      const { data, error: eEs } = await db.from("shop_prodotti").select("handle,lastmod").eq("shop", s.id).order("handle").range(from, from + 999);
      if (eEs) log.push(`${s.id} lettura esistenti: ${eEs.message}`);
      for (const d of data ?? []) esistenti.set(d.handle, d.lastmod);
      if (!data || data.length < 1000) break;
    }
    // Il lastmod della sitemap cambia ogni giorno per tutti i prodotti (sync giacenze): non è utile.
    // Si leggono subito i prodotti nuovi; gli altri vengono ricontrollati a rotazione (vedi RICONTROLLO_GIORNI).
    const nuovi = voci.filter((v) => !esistenti.has(v.handle));
    for (let i = 0; i < nuovi.length; i += 500) {
      await db.from("shop_prodotti").upsert(
        // checked_at null = da (ri)leggere gli SKU
        nuovi.slice(i, i + 500).map((v) => ({ shop: s.id, handle: v.handle, url: v.url, lastmod: v.lastmod, checked_at: null })),
        { onConflict: "shop,handle" },
      );
    }
    const inSitemap = new Set(voci.map((v) => v.handle));
    const rimossi = [...esistenti.keys()].filter((h) => !inSitemap.has(h));
    for (let i = 0; i < rimossi.length; i += 200) {
      await db.from("shop_prodotti").delete().eq("shop", s.id).in("handle", rimossi.slice(i, i + 200));
    }
    log.push(`${s.id}: ${voci.length} prodotti sul sito (${esistenti.size} già noti), ${nuovi.length} nuovi/modificati, ${rimossi.length} rimossi`);
  }

  // 2. SKU da leggere: prima i prodotti mai letti, poi quelli letti da più di RICONTROLLO_GIORNI
  let letti = 0;
  const quota = Math.ceil(max / SHOPS.length);
  const limite = new Date(Date.now() - RICONTROLLO_GIORNI * 86400_000).toISOString();
  for (const s of SHOPS) {
    const { data: mai, error: eSel } = await db.from("shop_prodotti")
      .select("handle").eq("shop", s.id).is("checked_at", null).limit(quota);
    if (eSel) log.push(`${s.id}: ${eSel.message}`);
    let daLeggere = mai ?? [];
    if (daLeggere.length < quota) {
      const { data: vecchi } = await db.from("shop_prodotti")
        .select("handle").eq("shop", s.id).lt("checked_at", limite)
        .order("checked_at").limit(quota - daLeggere.length);
      daLeggere = daLeggere.concat(vecchi ?? []);
    }
    let bloccato = 0;
    for (const p of daLeggere ?? []) {
      if (Date.now() - t0 > BUDGET_MS || letti >= max) break;
      const r = await fetch(`${s.base}/products/${encodeURIComponent(p.handle)}.js`, { headers: { Accept: "application/json" } });
      if (r.status === 429 || r.status === 430) {
        if (++bloccato >= 2) { log.push(`${s.id}: il sito limita le richieste, continuo al prossimo giro`); break; }
        await sleep(8000); continue;
      }
      if (r.status === 404) {
        await db.from("shop_prodotti").delete().eq("shop", s.id).eq("handle", p.handle);
      } else if (r.ok) {
        const j = await r.json();
        const skus = [...new Set((j.variants ?? []).map((v: { sku?: string }) => String(v.sku ?? "").trim()).filter(Boolean))];
        await db.from("shop_prodotti").update({ skus, titolo: j.title ?? null, checked_at: new Date().toISOString() })
          .eq("shop", s.id).eq("handle", p.handle);
        letti++;
      }
      await sleep(PAUSA_MS);
    }
  }

  const { count: mancanti } = await db.from("shop_prodotti").select("*", { count: "exact", head: true }).is("checked_at", null);
  log.push(`SKU letti ora: ${letti}, prodotti ancora da leggere: ${mancanti ?? "?"}`);

  // 3. Link in anagrafica
  const { data: esito, error } = await db.rpc("aggiorna_link_prodotti");
  if (error) return json({ error: error.message, log }, 500);
  return json({ ok: true, esito, log, secondi: Math.round((Date.now() - t0) / 1000) });
});
