-- 17/12/2026: riduce i log (Log Ingestion all'82% del piano Free).
-- m361-timbra-reminder girava ogni minuto 24h/24 (1440 esecuzioni/giorno).
-- Ora ogni 5 minuti, solo 06:00–21:55 UTC (= 07:00–22:55 ora italiana d'inverno,
-- 08:00–23:55 d'estate): 192 esecuzioni/giorno.
-- ATTENZIONE: la funzione confronta l'orario esatto (HH:MM) con l'inizio/fine turno,
-- quindi gli orari in turni_orari devono essere multipli di 5 minuti (oggi lo sono tutti).
select cron.alter_job(jobid, schedule := '*/5 6-21 * * *')
from cron.job where jobname = 'm361-timbra-reminder';
