-- Avvisi push dei Promemoria: ogni mattina (6:15 e 7:15 UTC = 8:15 ora italiana d'estate/inverno;
-- la funzione segna gli avvisi già inviati, quindi la seconda chiamata non manda doppioni)
select cron.unschedule('m361-promemoria-reminder')
where exists (select 1 from cron.job where jobname = 'm361-promemoria-reminder');

select cron.schedule('m361-promemoria-reminder', '15 6,7 * * *', $$
  SELECT net.http_post(
    url => 'https://hsalynvxazxqtmsvjrzc.supabase.co/functions/v1/send-promemoria-reminder',
    headers => '{"Content-Type":"application/json"}'::jsonb,
    body => '{}'::jsonb, timeout_milliseconds => 30000)
$$);
