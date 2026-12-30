-- Avvisi push dei Promemoria: ogni 15 minuti (i promemoria possono avere un orario e un anticipo in minuti/ore;
-- la funzione segna gli avvisi già inviati, quindi non manda doppioni)
select cron.unschedule('m361-promemoria-reminder')
where exists (select 1 from cron.job where jobname = 'm361-promemoria-reminder');

select cron.schedule('m361-promemoria-reminder', '*/15 * * * *', $$
  SELECT net.http_post(
    url => 'https://hsalynvxazxqtmsvjrzc.supabase.co/functions/v1/send-promemoria-reminder',
    headers => '{"Content-Type":"application/json"}'::jsonb,
    body => '{}'::jsonb, timeout_milliseconds => 30000)
$$);
