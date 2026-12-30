// Avvisi push dei Promemoria (cose con una scadenza: permesso furgone, gommista…).
// Gira ogni 15 minuti. Per ogni promemoria non fatto:
//  - avviso anticipato: quando mancano avviso_minuti alla scadenza (data + orario; senza orario si conta dalle 8:00);
//  - avviso del giorno: la mattina del giorno di scadenza dalle 8:00 (se c'è un orario prima delle 8, a quell'ora).
// Destinatari: responsabili acquisti + responsabili dell'emporio del promemoria.
import { createClient } from "jsr:@supabase/supabase-js@2";
import { getPushSubs, sendPushBatch, type VapidConfig } from "../_shared/notifiche_lib.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

type Promemoria = {
  id: string; emporio: string; titolo: string; scadenza: string; ora: string | null;
  avviso_giorni: number | null; avviso_minuti: number | null;
  notif_avviso_at: string | null; notif_giorno_at: string | null;
  condiviso_con: string[] | null; creato_da_id: string | null;
};

const MATTINA = "08:00";
function pad(n: number) { return String(n).padStart(2, "0"); }
// ora italiana come minuti da un'origine comune (data e ora "da orologio", senza fuso)
function adessoRoma(): { data: string; min: number } {
  const p = new Intl.DateTimeFormat("it-IT", {
    timeZone: "Europe/Rome", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric", hourCycle: "h23",
  }).formatToParts(new Date());
  const v = (t: string) => parseInt(p.find(x => x.type === t)!.value, 10);
  const data = `${v("year")}-${pad(v("month"))}-${pad(v("day"))}`;
  return { data, min: minuti(data, `${pad(v("hour"))}:${pad(v("minute"))}`) };
}
function minuti(data: string, ora: string): number {
  const [h, m] = ora.split(":").map(Number);
  return Date.UTC(+data.slice(0, 4), +data.slice(5, 7) - 1, +data.slice(8, 10), h, m) / 60000;
}
function fmtIt(s: string) { const [y, m, d] = s.split("-"); return `${d}/${m}/${y}`; }
function quanto(diffMin: number): string {
  if (diffMin < 60) return `tra ${Math.max(1, Math.round(diffMin))} minuti`;
  if (diffMin < 1440) { const h = Math.round(diffMin / 60); return h === 1 ? "tra 1 ora" : `tra ${h} ore`; }
  const g = Math.round(diffMin / 1440);
  return g === 1 ? "domani" : `tra ${g} giorni`;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const dryrun = new URL(req.url).searchParams.get("dryrun") === "1";

  const vapid: VapidConfig = {
    pub: Deno.env.get("VAPID_PUBLIC_KEY") ?? "",
    priv: Deno.env.get("VAPID_PRIVATE_KEY") ?? "",
    subject: Deno.env.get("VAPID_SUBJECT") ?? "mailto:info@meridiano361.it",
  };
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

  const now = adessoRoma();
  const log: string[] = [];
  const res = { adesso: now.data, dryrun, controllati: 0, avvisi: 0, push_inviate: 0, failed: 0, dettagli: [] as unknown[], log };

  const fino = new Date(now.data + "T00:00:00Z"); fino.setUTCDate(fino.getUTCDate() + 400);
  const { data, error } = await db.from("scadenze_promemoria")
    .select("id, emporio, titolo, scadenza, ora, avviso_giorni, avviso_minuti, notif_avviso_at, notif_giorno_at, condiviso_con, creato_da_id")
    .eq("fatto", false).gte("scadenza", now.data).lte("scadenza", fino.toISOString().slice(0, 10));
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
    const ora = p.ora ? p.ora.slice(0, 5) : null;
    const quando = minuti(p.scadenza, ora ?? MATTINA);            // momento della scadenza
    const anticipo = p.avviso_minuti ?? (p.avviso_giorni ?? 7) * 1440;
    const oraTxt = ora ? ` alle ${ora}` : "";
    const invii: Array<{ campo: "notif_avviso_at" | "notif_giorno_at"; body: string }> = [];

    // avviso anticipato (scaduto il momento: non si manda più)
    if (anticipo > 0 && !p.notif_avviso_at && now.min >= quando - anticipo && now.min < quando) {
      const diff = quando - now.min;
      const giornoStesso = p.scadenza === now.data;
      // giorni di calendario che mancano (senza orario si ragiona solo a giorni)
      const gg = Math.round((minuti(p.scadenza, "00:00") - minuti(now.data, "00:00")) / 1440);
      const ggTxt = gg === 0 ? "oggi" : gg === 1 ? "domani" : `tra ${gg} giorni`;
      invii.push({
        campo: "notif_avviso_at",
        body: diff < 1440 && ora
          ? `${p.titolo}: ${quanto(diff)}${giornoStesso ? "" : ` (${fmtIt(p.scadenza)}${oraTxt})`}.`
          : `${p.titolo}: scade ${ggTxt} (${fmtIt(p.scadenza)}${oraTxt}).`,
      });
    }
    // avviso del giorno: dalle 8 (o all'orario, se prima delle 8), fino al momento della scadenza
    const inizioGiorno = Math.min(minuti(p.scadenza, MATTINA), quando);
    if (p.scadenza === now.data && !p.notif_giorno_at && now.min >= inizioGiorno && (!ora || now.min <= quando)
        && !invii.length) {
      invii.push({ campo: "notif_giorno_at", body: `${p.titolo}: scade oggi${oraTxt}.` });
    }
    if (!invii.length) continue;

    // responsabili dell'emporio e acquisti + chi l'ha creato + chi è coinvolto (condiviso)
    const ids = [...new Set([...(await destinatari(p.emporio)), ...(p.condiviso_con ?? []), ...(p.creato_da_id ? [p.creato_da_id] : [])])];
    for (const inv of invii) {
      const payload = { title: `Promemoria — ${p.emporio}`, body: inv.body, url: "/pages/promemoria/promemoria.html", tag: `pm-${p.id}-${inv.campo}` };
      res.avvisi++;
      res.dettagli.push({ emporio: p.emporio, titolo: p.titolo, body: inv.body, destinatari: ids.length });
      if (dryrun) continue;
      const subs = await getPushSubs(db, ids);
      const r = await sendPushBatch(db, subs, payload, vapid, log);
      res.push_inviate += r.sent; res.failed += r.failed;
      // avviso anticipato mandato il giorno stesso della scadenza: vale anche come avviso del giorno (niente doppione)
      const upd: Record<string, string> = { [inv.campo]: new Date().toISOString() };
      if (inv.campo === "notif_avviso_at" && p.scadenza === now.data) upd.notif_giorno_at = upd[inv.campo];
      await db.from("scadenze_promemoria").update(upd).eq("id", p.id);
    }
  }

  return new Response(JSON.stringify(res, null, 2), { headers: { "Content-Type": "application/json", ...CORS } });
});
