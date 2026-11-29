import webpush from "npm:web-push@3";
import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

  const VAPID_PUB  = Deno.env.get("VAPID_PUBLIC_KEY")  ?? "";
  const VAPID_PRIV = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
  const VAPID_SUB  = Deno.env.get("VAPID_SUBJECT")     ?? "mailto:info@meridiano361.it";

  const db = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  let body: { emporio: string; nome_cliente: string; rating: number; commento?: string };
  try { body = await req.json(); }
  catch { return new Response(JSON.stringify({ error: "invalid json" }), { status: 400, headers: CORS }); }

  const { emporio, nome_cliente, rating, commento } = body;
  if (!emporio || !rating) {
    return new Response(JSON.stringify({ error: "emporio e rating obbligatori" }), { status: 400, headers: CORS });
  }

  const stelle = "★".repeat(rating) + "☆".repeat(5 - rating);
  const titolo = `${stelle} Nuova recensione — ${emporio}`;
  const testo  = commento
    ? `${nome_cliente}: "${commento.slice(0, 100)}"`
    : `${nome_cliente} ha lasciato ${rating} stelle`;

  // 1. Inserisci notifica in-app per gli operatori dell'emporio
  await db.from("notifiche").insert({
    titolo,
    testo,
    target: emporio.toLowerCase(),
    mittente: nome_cliente || "Cliente",
  });

  // 2. Push: trova subscriptions degli operatori di quell'emporio
  if (!VAPID_PUB || !VAPID_PRIV) {
    return new Response(JSON.stringify({ ok: true, push: false }), { headers: { "Content-Type": "application/json", ...CORS } });
  }

  try { webpush.setVapidDetails(VAPID_SUB, VAPID_PUB, VAPID_PRIV); }
  catch { return new Response(JSON.stringify({ ok: true, push: false }), { headers: { "Content-Type": "application/json", ...CORS } }); }

  const { data: subs } = await db
    .from("push_subscriptions")
    .select("endpoint, subscription, operatore_id")
    .eq("emporio", emporio);

  // Filtra operatori inattivi e con notifiche tessere disabilitate
  let filteredSubs = subs ?? [];
  if (filteredSubs.length > 0) {
    const opIds = [...new Set(filteredSubs.map(s => s.operatore_id).filter(Boolean))];
    const [{ data: prefsDisab }, { data: inattivi }] = await Promise.all([
      db.from("operatore_notif_prefs").select("operatore_id").eq("tipo", "tessere").eq("abilitato", false),
      db.from("operatori").select("id").eq("attivo", false).in("id", opIds),
    ]);
    const disabledIds = new Set((prefsDisab || []).map(p => p.operatore_id));
    const inativiIds  = new Set((inattivi  || []).map(o => String(o.id)));
    filteredSubs = filteredSubs.filter(s =>
      !disabledIds.has(s.operatore_id) && !inativiIds.has(s.operatore_id)
    );
  }

  const payload = JSON.stringify({ title: titolo, body: testo, url: "/pages/tessere/recensioni.html" });
  let sent = 0;
  for (const row of filteredSubs) {
    try {
      await webpush.sendNotification(row.subscription as webpush.PushSubscription, payload, { urgency: "normal", TTL: 86400 });
      sent++;
    } catch (e: unknown) {
      const status = (e as { statusCode?: number })?.statusCode;
      if (status === 404 || status === 410) {
        await db.from("push_subscriptions").delete().eq("endpoint", row.endpoint);
      }
    }
  }

  return new Response(JSON.stringify({ ok: true, push_sent: sent }), {
    headers: { "Content-Type": "application/json", ...CORS },
  });
});
