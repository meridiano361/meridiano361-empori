import webpush from "npm:web-push@3";
import { createClient } from "jsr:@supabase/supabase-js@2";
import {
  italyNow,
  getPushSubs,
  sendPushBatch,
  sendEmailViaResend,
  type VapidConfig,
} from "../_shared/notifiche_lib.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

function pad(n: number) { return String(n).padStart(2, "0"); }

function todayStr(): string {
  const { year, month, day } = italyNow();
  return `${year}-${pad(month)}-${pad(day)}`;
}

function addMonths(dateStr: string, n: number): string {
  const d = new Date(dateStr + "T00:00:00");
  d.setMonth(d.getMonth() + n);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function diffDays(a: string, b: string): number {
  return Math.round((new Date(b + "T00:00:00").getTime() - new Date(a + "T00:00:00").getTime()) / 86400000);
}

function fmtDateIta(d: string): string {
  const [y, m, day] = d.split("-");
  return `${day}/${m}/${y}`;
}

function empLabel(e: string | null): string {
  const map: Record<string, string> = {
    cremona: "Cremona", casalmaggiore: "Casalmaggiore",
    viadana: "Viadana", "reggio emilia": "Reggio Emilia", mantova: "Mantova",
  };
  return map[(e ?? "").toLowerCase()] ?? (e ?? "");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });

  const VAPID_PUB  = Deno.env.get("VAPID_PUBLIC_KEY")  ?? "";
  const VAPID_PRIV = Deno.env.get("VAPID_PRIVATE_KEY") ?? "";
  const VAPID_SUB  = Deno.env.get("VAPID_SUBJECT")     ?? "mailto:info@meridiano361.it";
  const vapid: VapidConfig = { pub: VAPID_PUB, priv: VAPID_PRIV, subject: VAPID_SUB };

  const urlObj = new URL(req.url);
  const dryrun = urlObj.searchParams.get("dryrun") === "1";
  const force  = dryrun || urlObj.searchParams.get("force") === "1";

  const { hour } = italyNow();
  if (!force && hour !== 8) {
    return new Response(JSON.stringify({ skipped: true, reason: `ora ${hour}, non sono le 8` }), {
      headers: { "Content-Type": "application/json", ...CORS },
    });
  }

  const db = createClient(
    Deno.env.get("SUPABASE_URL")!,
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  );

  const today = todayStr();
  const log: string[] = [];

  // 1. Trova l'ultima verifica per ogni cassetta (emporio + location)
  const { data: verifiche, error: vErr } = await db
    .from("cassetta_verifiche")
    .select("emporio,location,data_verifica")
    .order("data_verifica", { ascending: false });

  if (vErr) {
    return new Response(JSON.stringify({ error: vErr.message }), {
      headers: { "Content-Type": "application/json", ...CORS },
    });
  }

  // Raggruppa per emporio+location, tieni solo l'ultima
  const cassette = new Map<string, { emporio: string; location: string; ultima: string }>();
  for (const v of (verifiche ?? [])) {
    const key = `${v.emporio ?? ""}|${v.location ?? ""}`;
    if (!cassette.has(key)) {
      cassette.set(key, { emporio: v.emporio ?? "", location: v.location ?? "", ultima: v.data_verifica });
    }
  }

  log.push(`Cassette trovate: ${cassette.size}`);

  // 2. Trova incaricati e delegati
  const { data: operatori } = await db
    .from("operatori")
    .select("id,nome,cognome,email")
    .or("is_incaricato_primo_soccorso.eq.true,is_delegato_cassetta_ps.eq.true")
    .eq("attivo", true);

  const destinatari = (operatori ?? []).map((o: any) => ({ id: o.id, nome: `${o.nome ?? ""} ${o.cognome ?? ""}`.trim(), email: o.email }));
  log.push(`Destinatari: ${destinatari.length}`);

  if (!destinatari.length) {
    return new Response(JSON.stringify({ log, skipped: true, reason: "nessun destinatario" }), {
      headers: { "Content-Type": "application/json", ...CORS },
    });
  }

  // Push subs
  const opIds = destinatari.map((d: any) => d.id);
  const subs = await getPushSubs(db, opIds);
  webpush.setVapidDetails(vapid.subject, vapid.pub, vapid.priv);

  const sent: string[] = [];
  const emailDests = destinatari.filter((d: any) => d.email).map((d: any) => d.email);

  for (const [, c] of cassette) {
    const prossima = addMonths(c.ultima, 3);
    const giorni   = diffDays(today, prossima); // positivo = ancora giorni; negativo = scaduto

    // Invia se: 7gg prima, 1gg prima, giorno stesso, o ogni giorno dopo la scadenza
    const shouldNotify = giorni === 7 || giorni === 1 || giorni === 0 || giorni < 0;
    if (!shouldNotify) continue;

    const sede = empLabel(c.emporio) + (c.location ? ` — ${c.location}` : "");
    let titolo: string;
    let corpo: string;

    if (giorni < 0) {
      const gg = Math.abs(giorni);
      titolo = `🚨 Cassetta PS scaduta — ${sede}`;
      corpo  = `La verifica della cassetta PS (${sede}) era prevista il ${fmtDateIta(prossima)} ed è scaduta da ${gg} giorn${gg === 1 ? "o" : "i"}. Effettuare la verifica il prima possibile.`;
    } else if (giorni === 0) {
      titolo = `🔴 Cassetta PS — verifica oggi (${sede})`;
      corpo  = `Oggi scade la verifica trimestrale della cassetta PS (${sede}). Procedere con il controllo.`;
    } else if (giorni === 1) {
      titolo = `🟡 Cassetta PS — verifica domani (${sede})`;
      corpo  = `Domani (${fmtDateIta(prossima)}) scade la verifica trimestrale della cassetta PS (${sede}).`;
    } else {
      titolo = `🟠 Cassetta PS — verifica tra 7 giorni (${sede})`;
      corpo  = `La verifica trimestrale della cassetta PS (${sede}) è prevista il ${fmtDateIta(prossima)} (tra 7 giorni).`;
    }

    if (!dryrun) {
      // Push
      const payload = JSON.stringify({ title: titolo, body: corpo, url: "/pages/cassetta-ps/index.html" });
      await sendPushBatch(subs, payload, vapid);

      // Email — una per destinatario
      for (const email of emailDests) {
        await sendEmailViaResend(email, titolo, `<p>${corpo}</p><p><a href="https://meridiano361-empori.vercel.app/pages/cassetta-ps/index.html">Vai alla Cassetta PS</a></p>`);
      }
    }

    sent.push(`${sede}: giorni=${giorni} → "${titolo}"`);
    log.push(`Notifica inviata: ${sede} (giorni=${giorni})`);
  }

  return new Response(JSON.stringify({ ok: true, dryrun, log, sent }), {
    headers: { "Content-Type": "application/json", ...CORS },
  });
});
