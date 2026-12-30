// Avvisi push dei Promemoria (cose con una scadenza: permesso furgone, gommista…).
// Ogni mattina: un avviso "tra N giorni" (N = avviso_giorni del promemoria) e uno il giorno della scadenza.
// Destinatari: responsabili acquisti + responsabili dell'emporio del promemoria.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { getPushSubs, sendPushBatch, type VapidConfig } from "../_shared/notifiche_lib.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type Promemoria = {
  id: string; emporio: string; titolo: string; scadenza: string; avviso_giorni: number;
  notif_avviso_at: string | null; notif_giorno_at: string | null;
};

function pad(n: number) { return String(n).padStart(2, "0"); }
function oggiRoma(): string {
  const p = new Intl.DateTimeFormat("it-IT", { timeZone: "Europe/Rome", year: "numeric", month: "numeric", day: "numeric" }).formatToParts(new Date());
  const v = (t: string) => parseInt(p.find(x => x.type === t)!.value, 10);
  return `${v("year")}-${pad(v("month"))}-${pad(v("day"))}`;
}
function giorniAlla(scad: string, oggi: string): number {
  return Math.round((new Date(scad + "T00:00:00Z").getTime() - new Date(oggi + "T00:00:00Z").getTime()) / 86400000);
}
function fmtIt(s: string) { const [y, m, d] = s.split("-"); return `${d}/${m}/${y}`; }

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const dryrun = new URL(req.url).searchParams.get("dryrun") === "1";

  const vapid: VapidConfig = {
    pub: Deno.env.get("VAPID_PUBLIC_KEY") ?? "",
    priv: Deno.env.get("VAPID_PRIVATE_KEY") ?? "",
    subject: Deno.env.get("VAPID_SUBJECT") ?? "mailto:info@meridiano361.it",
  };
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const oggi = oggiRoma();
  const log: string[] = [];
  const res = { date: oggi, dryrun, controllati: 0, avvisi: 0, push_inviate: 0, failed: 0, dettagli: [] as unknown[], log };

  // non fatti, con scadenza da oggi fino a 31 giorni (l'anticipo massimo è 30)
  const fino = new Date(oggi + "T00:00:00Z"); fino.setUTCDate(fino.getUTCDate() + 31);
  const { data, error } = await db.from("scadenze_promemoria")
    .select("id, emporio, titolo, scadenza, avviso_giorni, notif_avviso_at, notif_giorno_at")
    .eq("fatto", false).gte("scadenza", oggi).lte("scadenza", fino.toISOString().slice(0, 10));
  if (error) return new Response(JSON.stringify({ error: error.message }), { status: 500, headers: { "Content-Type": "application/json", ...CORS } });

  const destCache: Record<string, string[]> = {};
  async function destinatari(emporio: string): Promise<string[]> {
    const k = (emporio ?? "").toLowerCase().trim();
    if (destCache[k]) return destCache[k];
    const { data: ops } = await db.from("operatori").select("id, is_resp_acquisti, is_resp_emporio")
      .eq("attivo", true).ilike("emporio", k);
    const ids = (ops ?? []).filter((o: any) => o.is_resp_acquisti || o.is_resp_emporio).map((o: any) => o.id);
    return (destCache[k] = [...new Set(ids)] as string[]);
  }

  for (const p of (data ?? []) as Promemoria[]) {
    res.controllati++;
    const g = giorniAlla(p.scadenza, oggi);
    let campo: "notif_avviso_at" | "notif_giorno_at" | null = null;
    let body = "";
    if (g === 0 && !p.notif_giorno_at) {
      campo = "notif_giorno_at";
      body = `${p.titolo}: scade oggi.`;
    } else if (g > 0 && g <= (p.avviso_giorni || 7) && !p.notif_avviso_at) {
      campo = "notif_avviso_at";
      body = `${p.titolo}: scade ${g === 1 ? "domani" : `tra ${g} giorni`} (${fmtIt(p.scadenza)}).`;
    }
    if (!campo) continue;

    const payload = {
      title: `Promemoria — ${p.emporio}`,
      body,
      url: "/pages/promemoria/promemoria.html",
      tag: `pm-${p.id}-${campo}`,
    };
    const ids = await destinatari(p.emporio);
    res.avvisi++;
    res.dettagli.push({ emporio: p.emporio, titolo: p.titolo, giorni: g, body, destinatari: ids.length });
    if (dryrun) continue;

    const subs = await getPushSubs(db, ids);
    const r = await sendPushBatch(db, subs, payload, vapid, log);
    res.push_inviate += r.sent; res.failed += r.failed;
    await db.from("scadenze_promemoria").update({ [campo]: new Date().toISOString() }).eq("id", p.id);
  }

  return new Response(JSON.stringify(res, null, 2), { headers: { "Content-Type": "application/json", ...CORS } });
});
