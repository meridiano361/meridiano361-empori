-- 15/12/2026: avviso push agli admin quando il DB si avvicina al limite del piano Free (500 MB).
-- Controllo giornaliero; massimo un avviso ogni 3 giorni.
create table if not exists public.m361_alert_log (
  id bigserial primary key,
  tipo text not null,
  dettaglio text,
  inviato_at timestamptz not null default now()
);
alter table public.m361_alert_log enable row level security;

create or replace function public.m361_check_db_size(p_bearer text, p_soglia_mb int default 300)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_size bigint := pg_database_size(current_database());
  v_ids  text[];
begin
  if v_size < p_soglia_mb::bigint * 1024 * 1024 then
    return 'ok: ' || pg_size_pretty(v_size);
  end if;
  if exists (select 1 from m361_alert_log where tipo = 'db_size' and inviato_at > now() - interval '3 days') then
    return 'gia avvisato: ' || pg_size_pretty(v_size);
  end if;
  -- Admin = stessa definizione di is_admin_user() (ruolo admin o email elencate nella funzione)
  select array_agg(id::text) into v_ids
  from operatori
  where attivo = true
    and (ruolo = 'admin'
         or email in (select (regexp_matches(pg_get_functiondef('public.is_admin_user'::regproc),
                                             '''([^'']+@[^'']+)''', 'g'))[1]));
  if v_ids is null or array_length(v_ids, 1) = 0 then
    return 'nessun admin trovato';
  end if;
  perform net.http_post(
    url     := 'https://hsalynvxazxqtmsvjrzc.supabase.co/functions/v1/send-notification',
    headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || p_bearer),
    body    := jsonb_build_object(
      'target', 'tutti',
      'operatore_ids', to_jsonb(v_ids),
      'tipo', 'generali',
      'url', '/',
      'titolo', '⚠️ Database quasi pieno',
      'testo', format('Il database Empori occupa %s su 500 MB del piano gratuito Supabase. Oltre i 500 MB l''app viene bloccata: intervenire subito (pulizia log o piano Pro).', pg_size_pretty(v_size))
    )
  );
  insert into m361_alert_log (tipo, dettaglio) values ('db_size', pg_size_pretty(v_size));
  return 'avviso inviato: ' || pg_size_pretty(v_size);
end;
$$;
revoke all on function public.m361_check_db_size(text, int) from public, anon, authenticated;

-- Job giornaliero alle 08:00 UTC (09:00 ora italiana), stessa chiave degli altri job
select cron.unschedule(jobid) from cron.job where jobname = 'm361-avviso-db-size';
select cron.schedule('m361-avviso-db-size', '0 8 * * *',
  format('select public.m361_check_db_size(%L)', (regexp_match(command, 'Bearer ([^"\\]+)'))[1]))
from cron.job where jobname = 'm361-timbra-reminder';
