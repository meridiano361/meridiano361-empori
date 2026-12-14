-- Aggiorna cron compleanno: dalle 9:00 alle 8:30 italiane,
-- e cambia logica: notifica solo a operatori in turno quel giorno
-- 06:30 UTC = 08:30 CEST (estate, UTC+2)
-- 07:30 UTC = 08:30 CET  (inverno, UTC+1)

SELECT cron.unschedule('m361-birthday-reminder');

SELECT cron.schedule(
  'm361-birthday-reminder',
  '30 6,7 * * *',
  $$
    SELECT net.http_post(
      url                  => 'https://hsalynvxazxqtmsvjrzc.supabase.co/functions/v1/send-birthday-reminder',
      headers              => '{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhzYWx5bnZ4YXp4cXRtc3ZqcnpjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc3MjQ3MjcsImV4cCI6MjA5MzMwMDcyN30.JW4nsMrrfuI8BTg4bn2v74seVJ-_prfxZ1PQp5T18a8"}'::jsonb,
      body                 => '{}'::jsonb,
      timeout_milliseconds => 30000
    )
  $$
);

-- Verifica:
-- SELECT jobname, schedule, active FROM cron.job WHERE jobname = 'm361-birthday-reminder';
