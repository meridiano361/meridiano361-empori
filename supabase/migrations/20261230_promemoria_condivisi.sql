-- Promemoria condivisi con altri operatori.
-- Chi è nell'elenco riceve gli avvisi push; se è un fattorino, il promemoria compare anche
-- nella sua giornata in Consegne, in ordine di orario insieme alle consegne.
ALTER TABLE scadenze_promemoria ADD COLUMN IF NOT EXISTS condiviso_con uuid[] NOT NULL DEFAULT '{}';
ALTER TABLE scadenze_promemoria ADD COLUMN IF NOT EXISTS creato_da_id  uuid;
CREATE INDEX IF NOT EXISTS idx_spm_condiviso ON scadenze_promemoria USING gin (condiviso_con);
