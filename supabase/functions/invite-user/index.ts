import { createClient } from "jsr:@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DEFAULT_PASSWORD = "123456";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

  // Sicurezza (20/12/2026): solo un admin collegato può creare accessi o reimpostare password.
  // Prima bastava la chiave pubblica dell'app → chiunque poteva cambiare la password di chiunque.
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) {
    return new Response(JSON.stringify({ error: "non autorizzato" }), { status: 401, headers: CORS });
  }
  const asUser = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_ANON_KEY")!, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: who, error: whoErr } = await asUser.auth.getUser(token);
  if (whoErr || !who?.user) {
    return new Response(JSON.stringify({ error: "sessione non valida: rientra nell'app" }), { status: 401, headers: CORS });
  }
  const { data: isAdmin } = await asUser.rpc("is_admin_user");

  let body: { email?: string; password?: string; reset?: boolean };
  try { body = await req.json(); }
  catch { return new Response(JSON.stringify({ error: "invalid json" }), { status: 400, headers: CORS }); }

  const { email, reset = false } = body;
  let { password = DEFAULT_PASSWORD } = body;
  if (!email) {
    return new Response(JSON.stringify({ error: "email mancante" }), { status: 400, headers: CORS });
  }

  const db = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  // Non admin: il responsabile del personale può solo CREARE l'accesso (password iniziale standard)
  // per un operatore del proprio emporio; mai reimpostare password.
  if (isAdmin !== true) {
    const norm = (s: string | null | undefined) => (s || "").toLowerCase().replace(/[^a-z]/g, "");
    const { data: me } = await db.from("operatori")
      .select("id,emporio,is_resp_personale,attivo")
      .or(`auth_id.eq.${who.user.id},email.ilike.${who.user.email}`)
      .limit(1).maybeSingle();
    const { data: target } = await db.from("operatori")
      .select("id,emporio").ilike("email", email).limit(1).maybeSingle();
    const ok = me && me.attivo !== false && me.is_resp_personale === true && !reset &&
      target && norm(target.emporio) === norm(me.emporio);
    if (!ok) {
      return new Response(JSON.stringify({ error: "solo un amministratore (o il responsabile del personale, per gli operatori del proprio emporio) può creare accessi" }), { status: 403, headers: CORS });
    }
    password = DEFAULT_PASSWORD;
  }

  // Prova a creare l'utente
  const { data, error } = await db.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });

  if (error) {
    const alreadyExists =
      error.message?.toLowerCase().includes("already registered") ||
      error.message?.toLowerCase().includes("already been registered");

    if (alreadyExists) {
      // Utente già esistente: resetta la password SOLO se reset=true (richiesta esplicita)
      if (!reset) {
        return new Response(JSON.stringify({ ok: true, already_exists: true, password_unchanged: true }), {
          headers: { "Content-Type": "application/json", ...CORS },
        });
      }

      const { data: list } = await db.auth.admin.listUsers();
      const existing = list?.users?.find((u) => u.email?.toLowerCase() === email.toLowerCase());
      if (existing) {
        const { error: updateErr } = await db.auth.admin.updateUserById(existing.id, { password, email_confirm: true });
        if (updateErr) {
          return new Response(JSON.stringify({ error: updateErr.message }), { status: 400, headers: CORS });
        }
        return new Response(JSON.stringify({ ok: true, user_id: existing.id, reset: true }), {
          headers: { "Content-Type": "application/json", ...CORS },
        });
      }
    }
    return new Response(JSON.stringify({ error: error.message }), { status: 400, headers: CORS });
  }

  return new Response(JSON.stringify({ ok: true, user_id: data.user?.id, created: true }), {
    headers: { "Content-Type": "application/json", ...CORS },
  });
});
