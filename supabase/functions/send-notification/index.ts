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

  let body: { target: string; titolo: string; testo: string; mittente?: string; tipo?: string; operatore_ids?: string[]; url?: string };
  try { body = await req.json(); }
  catch { return new Response(JSON.stringify({ error: "invalid json" }), { status: 400, headers: CORS }); }

  // Sicurezza (20/12/2026): prima chiunque con la chiave pubblica poteva mandare notifiche a tutti.
  // Ora: chiave di servizio o operatore collegato → tutto; solo chiave pubblica → SOLO verso gli admin
  // (serve a "Richiedi accesso" e all'avviso automatico sulla dimensione del database).
  {
    const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
    const isService = !!token && token === Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    let isUser = false;
    if (!isService && token) {
      const { data: who } = await db.auth.getUser(token);
      isUser = !!who?.user;
    }
    if (!isService && !isUser) {
      const ids = body?.operatore_ids || [];
      const { data: adminIds } = await db.rpc("m361_admin_ids");
      const admin = new Set((adminIds || []).map((r: unknown) => String(typeof r === "object" && r ? Object.values(r)[0] : r)));
      if (!ids.length || !ids.every((id) => admin.has(String(id)))) {
        return new Response(JSON.stringify({ error: "non autorizzato: accedi all'app per inviare notifiche" }), { status: 401, headers: { "Content-Type": "application/json", ...CORS } });
      }
    }
  }

  // tipo: categoria notifica — usato per rispettare le preferenze operatore.
  // Default "generali" (notifiche admin manuali).
  const { target, titolo, testo, tipo = "generali", operatore_ids, url = "/" } = body;

  const results = {
    push_sent: 0,
    push_failed: 0,
    push_removed: 0,
    subscribers_found: 0,
    vapid_configured: !!(VAPID_PUB && VAPID_PRIV),
    errors: [] as string[],
  };

  if (!VAPID_PUB || !VAPID_PRIV) {
    results.errors.push("VAPID keys not configured");
    return new Response(JSON.stringify(results), { headers: { "Content-Type": "application/json", ...CORS } });
  }

  try {
    webpush.setVapidDetails(VAPID_SUB, VAPID_PUB, VAPID_PRIV);
  } catch (e: unknown) {
    results.errors.push("VAPID setup error: " + String(e));
    return new Response(JSON.stringify(results), { headers: { "Content-Type": "application/json", ...CORS } });
  }

  // Carica subscriptions: per operatore_ids (preciso) oppure per emporio target
  let q = db
    .from("push_subscriptions")
    .select("endpoint, subscription, emporio, operatore_nome, operatore_id");
  if (operatore_ids?.length) {
    q = q.in("operatore_id", operatore_ids);
  } else if (target !== "tutti") {
    q = q.eq("emporio", target);
  }
  const { data: rawSubs, error: dbErr } = await q;

  if (dbErr) {
    results.errors.push("DB error: " + dbErr.message);
    return new Response(JSON.stringify(results), { headers: { "Content-Type": "application/json", ...CORS } });
  }

  // Filtra per preferenze notifiche: escludi chi ha disabilitato questa categoria.
  // Se la riga in operatore_notif_prefs non esiste → default = abilitato.
  let filteredSubs = rawSubs ?? [];
  if (filteredSubs.length > 0) {
    const [{ data: prefsDisab }, { data: inattivi }] = await Promise.all([
      db.from("operatore_notif_prefs")
        .select("operatore_id")
        .eq("tipo", tipo)
        .eq("abilitato", false),
      db.from("operatori")
        .select("id")
        .eq("attivo", false),
    ]);

    const disabledIds = new Set((prefsDisab || []).map(p => p.operatore_id as string));
    const inativiIds  = new Set((inattivi  || []).map(o => String(o.id)));

    filteredSubs = filteredSubs.filter(s =>
      (!s.operatore_id || !disabledIds.has(s.operatore_id)) &&
      (!s.operatore_id || !inativiIds.has(s.operatore_id))
    );
  }

  results.subscribers_found = filteredSubs.length;
  const payload = JSON.stringify({ title: titolo, body: testo || "", url });

  await Promise.all(filteredSubs.map(async (row) => {
    try {
      await webpush.sendNotification(row.subscription as webpush.PushSubscription, payload, { urgency: "high", TTL: 86400 });
      results.push_sent++;
    } catch (e: unknown) {
      const status = (e as { statusCode?: number })?.statusCode;
      const msg    = (e as { message?: string })?.message ?? String(e);
      if (status === 404 || status === 410) {
        await db.from("push_subscriptions").delete().eq("endpoint", row.endpoint);
        results.push_removed++;
      } else {
        results.push_failed++;
        results.errors.push(`send_err(${status ?? "?"}): ${msg.slice(0, 120)}`);
      }
    }
  }));

  return new Response(JSON.stringify(results), {
    headers: { "Content-Type": "application/json", ...CORS },
  });
});
