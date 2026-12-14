import webpush from "npm:web-push@3";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { italyNow, getPushSubs, sendPushBatch, type VapidConfig } from "../_shared/notifiche_lib.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

  const VAPID_PUB  = Deno.env.get("VAPID_PUBLIC_KEY")  ?? "";
  const VAPID_PRIV = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
  const VAPID_SUB  = Deno.env.get("VAPID_SUBJECT")     ?? "mailto:info@meridiano361.it";
  const vapid: VapidConfig = { pub: VAPID_PUB, priv: VAPID_PRIV, subject: VAPID_SUB };

  const urlObj = new URL(req.url);
  const dryrun = urlObj.searchParams.get("dryrun") === "1";
  const force  = dryrun || urlObj.searchParams.get("force") === "1";

  const { hour, day, month, year } = italyNow();

  // Esegui solo alle 8:30 italiane (cron fires a :30 UTC 6,7 → 8:30 CEST/CET)
  if (!force && hour !== 8) {
    return new Response(
      JSON.stringify({ skipped: true, reason: `ora ${hour}h, non sono le 8:30` }),
      { headers: { "Content-Type": "application/json", ...CORS } },
    );
  }

  const db = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const log: string[] = [];

  // 1. Clienti che compiono gli anni oggi
  const { data: tuttiClienti, error: bdErr } = await db
    .from("clienti")
    .select("id, nome, cognome, data_nascita")
    .not("data_nascita", "is", null);

  if (bdErr) {
    return new Response(JSON.stringify({ error: bdErr.message }), {
      status: 500, headers: { "Content-Type": "application/json", ...CORS },
    });
  }

  const oggiCompleanni = (tuttiClienti ?? []).filter((c: { data_nascita: string }) => {
    const d = new Date(c.data_nascita);
    return d.getDate() === day && (d.getMonth() + 1) === month;
  });

  if (!oggiCompleanni.length) {
    return new Response(
      JSON.stringify({ skipped: true, reason: "nessun compleanno oggi", date: `${day}/${month}` }),
      { headers: { "Content-Type": "application/json", ...CORS } },
    );
  }

  const nomi = oggiCompleanni.map((c: { nome: string; cognome?: string }) =>
    `${c.nome}${c.cognome ? " " + c.cognome : ""}`.trim()
  ).join(", ");

  log.push(`Compleanni oggi (${day}/${month}): ${nomi}`);

  // 2. Operatori in turno oggi
  const [
    { data: rawTurni },
    { data: tuttiOp },
    { data: prefsDisab },
  ] = await Promise.all([
    db.from("turni")
      .select("emporio, turno, operatori, assenze")
      .eq("anno", year).eq("mese", month).eq("giorno", day).eq("aperto", true),
    db.from("operatori").select("id, nome").eq("attivo", true),
    db.from("operatore_notif_prefs")
      .select("operatore_id").eq("tipo", "generali").eq("abilitato", false),
  ]);

  if (!rawTurni?.length) {
    return new Response(
      JSON.stringify({ skipped: true, reason: "nessun turno aperto oggi, nessuna notifica inviata", compleanni: nomi }),
      { headers: { "Content-Type": "application/json", ...CORS } },
    );
  }

  // Nomi degli operatori assenti oggi
  const assentiOggi = new Set<string>();
  for (const t of rawTurni) {
    for (const key of Object.keys(t.assenze ?? {})) {
      const nome = key.split("|").slice(4).join("|");
      if (nome) assentiOggi.add(nome.toLowerCase().trim());
    }
  }

  // Nomi unici in turno oggi (non rimossi, non assenti)
  const nomiInTurno = new Set<string>();
  for (const t of rawTurni) {
    for (const op of (t.operatori ?? []) as Array<{ nome?: string; rimosso?: boolean }>) {
      if (!op.nome || op.rimosso) continue;
      if (assentiOggi.has(op.nome.toLowerCase().trim())) continue;
      nomiInTurno.add(op.nome.toLowerCase().trim());
    }
  }

  log.push(`Operatori in turno oggi: ${[...nomiInTurno].join(", ") || "nessuno"}`);

  if (!nomiInTurno.size) {
    return new Response(
      JSON.stringify({ skipped: true, reason: "nessun operatore in turno oggi", compleanni: nomi }),
      { headers: { "Content-Type": "application/json", ...CORS } },
    );
  }

  // Mappa nome → id operatore
  const nomeToId = new Map<string, string>();
  for (const op of tuttiOp ?? []) {
    if (op.nome) nomeToId.set(op.nome.toLowerCase().trim(), op.id);
  }

  const disabledIds = new Set((prefsDisab ?? []).map(p => p.operatore_id as string));

  // UUID degli operatori in turno, esclusi chi ha disabilitato le notifiche generali
  const opIds: string[] = [];
  for (const nome of nomiInTurno) {
    const id = nomeToId.get(nome);
    if (id && !disabledIds.has(id)) opIds.push(id);
  }

  log.push(`Destinatari notifica: ${opIds.length} operatori`);

  if (!opIds.length) {
    return new Response(
      JSON.stringify({ skipped: true, reason: "nessun destinatario abilitato", compleanni: nomi }),
      { headers: { "Content-Type": "application/json", ...CORS } },
    );
  }

  // 3. Push subscriptions dei destinatari
  webpush.setVapidDetails(vapid.subject, vapid.pub, vapid.priv);
  const subs = await getPushSubs(db, opIds);
  log.push(`Subscriptions trovate: ${subs.length}`);

  // 4. Una sola notifica con tutti i compleanni del giorno
  const nCompleanni = oggiCompleanni.length;
  const corpo = nCompleanni === 1
    ? `Oggi e il compleanno di ${nomi}. Ricorda di fare gli auguri!`
    : `Compleanni di oggi: ${nomi}. Ricorda di fare gli auguri!`;

  const payload = JSON.stringify({
    title: "Meridiano 361",
    body: corpo,
    url: "/pages/rubrica/index.html",
    tag: `m361-bday-${day}-${month}-${year}`,
  });

  if (!dryrun) {
    await sendPushBatch(subs, payload, vapid);
  }

  return new Response(
    JSON.stringify({ ok: true, dryrun, compleanni: nomi, destinatari: opIds.length, subscriptions: subs.length, log }),
    { headers: { "Content-Type": "application/json", ...CORS } },
  );
});
