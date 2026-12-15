-- 15/12/2026 (approvato dall'utente): cron.job_run_details = solo registro esecuzioni dei job (306 MB).
-- Nessun dato applicativo coinvolto. Si tengono gli ultimi 7 giorni.
begin;
set local lock_timeout = '30s';
create temp table _keep_cron on commit drop as
  select * from cron.job_run_details where start_time > now() - interval '7 days';
truncate cron.job_run_details;
insert into cron.job_run_details select * from _keep_cron;

-- Pulizia automatica ogni notte alle 03:30 UTC: registro job > 7 giorni, risposte HTTP > 1 giorno
select cron.unschedule(jobid) from cron.job where jobname = 'm361-pulizia-log';
select cron.schedule('m361-pulizia-log', '30 3 * * *', $$
  delete from cron.job_run_details where start_time < now() - interval '7 days';
  delete from net._http_response where created < now() - interval '1 day';
$$);
commit;
