-- 15/12/2026: DB oltre quota (597 MB). net._http_response = solo risposte HTTP di pg_net (log tecnico, 258 MB).
-- Approvato dall'utente. Nessun dato applicativo coinvolto.
set lock_timeout = '30s';
truncate net._http_response;
