-- Rileva i link prodotti (shop.meridiano361.it / on-earth.it) ogni 15 minuti
select cron.unschedule('m361-sync-link-prodotti') where exists (select 1 from cron.job where jobname = 'm361-sync-link-prodotti');
select cron.schedule('m361-sync-link-prodotti', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://hsalynvxazxqtmsvjrzc.supabase.co/functions/v1/sync-link-prodotti',
    headers := '{"Content-Type":"application/json"}'::jsonb,
    body := '{}'::jsonb,
    timeout_milliseconds := 150000
  )
$$);
