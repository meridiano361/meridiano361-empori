-- Cron job: ogni giorno alle 8:00 ora italiana controlla le cassette PS
-- e invia notifiche push + email a incaricati e delegati.
-- Invia: 7 giorni prima, 1 giorno prima, il giorno stesso della scadenza,
-- e ogni giorno finché la verifica non viene effettuata.
--
-- 06:00 UTC = 08:00 CEST (estate, UTC+2)
-- 07:00 UTC = 08:00 CET  (inverno, UTC+1)
-- La Edge Function verifica internamente l'ora italiana.
--
-- ISTRUZIONE: eseguire nel Supabase SQL Editor (richiede pg_cron e pg_net).

SELECT cron.schedule(
  'm361-cassetta-ps-reminder',
  '0 6,7 * * *',
  $$
    SELECT net.http_post(
      url     => 'https://hsalynvxazxqtmsvjrzc.supabase.co/functions/v1/send-cassetta-ps-reminder',
      headers => '{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhzYWx5bnZ4YXp4cXRtc3ZqcnpjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc3MjQ3MjcsImV4cCI6MjA5MzMwMDcyN30.JW4nsMrrfuI8BTg4bn2v74seVJ-_prfxZ1PQp5T18a8"}'::jsonb,
      body    => '{}'::jsonb
    )
  $$
);

-- Per verificare: SELECT jobname, schedule FROM cron.job WHERE jobname = 'm361-cassetta-ps-reminder';
-- Per rimuovere: SELECT cron.unschedule('m361-cassetta-ps-reminder');
