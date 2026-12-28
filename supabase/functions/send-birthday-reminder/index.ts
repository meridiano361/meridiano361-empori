import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  italyNow,
  getPushSubs,
  sendPushBatch,
  resolveOperatorIds,
  type VapidConfig,
} from "../_shared/notifiche_lib.ts";

// Promemoria compleanni clienti: OGNI MATTINA UNA SOLA notifica push (non una per cliente)
// che ricorda di inviare gli auguri ai clienti che compiono gli anni oggi.
// Cron m361-birthday-reminder: '0 7,8 * * *' UTC -> agisce solo quando in Italia sono le 9.
// Destinatari decisi dall'admin il 28/12/2026: Emilio Mazzolari e Chiara Monteverdi.

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DESTINATARI = "Emilio Mazzolari, Chiara Monteverdi";
const TITOLO = "Compleanni di oggi";
const TESTO = "Invia gli auguri ai clienti che compiono gli anni oggi";

const json = (obj: unknown, status = 200) =>
  new Response(JSON.stringify(obj, null, 2), { status, headers: { "Content-Type": "application/json", ...CORS } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

  const vapid: VapidConfig = {
    pub: Deno.env.get("VAPID_PUBLIC_KEY") ?? "",
    priv: Deno.env.get("VAPID_PRIVATE_KEY") ?? "",
    subject: Deno.env.get("VAPID_SUBJECT") ?? "mailto:info@meridiano361.it",
  };

  const urlObj = new URL(req.url);
  const dryrun = urlObj.searchParams.get("dryrun") === "1";
  const force = dryrun || urlObj.searchParams.get("force") === "1";

  const { hour, day, month, year } = italyNow();
  if (!force && hour !== 9) return json({ skipped: true, reason: `ora italiana: ${hour}h (non le 9:00)` });

  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const log: string[] = [];

  // Clienti che compiono gli anni oggi
  const { data: clienti, error } = await db
    .from("clienti")
    .select("id, nome, cognome, data_nascita")
    .not("data_nascita", "is", null);
  if (error) return json({ error: error.message }, 500);

  const oggi = (clienti ?? []).filter((c: { data_nascita: string }) => {
    const [, mm, dd] = String(c.data_nascita).slice(0, 10).split("-").map(Number);
    return dd === day && mm === month;
  });
  const nomi = oggi.map((c: { nome?: string; cognome?: string }) => `${c.nome ?? ""} ${c.cognome ?? ""}`.trim());
  if (!oggi.length) return json({ skipped: true, reason: "nessun compleanno oggi", date: `${day}/${month}` });
  log.push(`Compleanni oggi (${day}/${month}): ${oggi.length} — ${nomi.join(", ")}`);

  // Destinatari e loro dispositivi
  const opIds = await resolveOperatorIds(db, DESTINATARI);
  const subs = await getPushSubs(db, opIds);
  log.push(`Destinatari: ${opIds.length} operatori, ${subs.length} dispositivi`);

  const payload = {
    title: TITOLO,
    body: TESTO,
    url: "/pages/tessere/index.html?sezione=compleanni", // pagina Compleanni, da cui si mandano gli auguri
    tag: `m361-bday-${day}-${month}-${year}`, // un'unica notifica al giorno (sostituisce eventuali doppioni)
  };

  if (dryrun) return json({ dryrun: true, compleanni: nomi, destinatari: DESTINATARI, dispositivi: subs.length, payload, log });

  const r = await sendPushBatch(db, subs, payload, vapid, log);
  return json({ ok: true, compleanni: nomi, destinatari: DESTINATARI, inviate: r.sent, fallite: r.failed, log });
});
