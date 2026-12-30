-- Promemoria: orario, ripetizione e avviso personalizzabili
ALTER TABLE scadenze_promemoria ADD COLUMN IF NOT EXISTS ora           time;     -- orario (facoltativo)
ALTER TABLE scadenze_promemoria ADD COLUMN IF NOT EXISTS ripeti_ogni   integer;  -- es. 2
ALTER TABLE scadenze_promemoria ADD COLUMN IF NOT EXISTS ripeti_unita  text;     -- giorni | settimane | mesi | anni
ALTER TABLE scadenze_promemoria ADD COLUMN IF NOT EXISTS avviso_minuti integer;  -- anticipo dell'avviso in minuti

ALTER TABLE scadenze_promemoria DROP CONSTRAINT IF EXISTS scadenze_promemoria_ripeti_check;
ALTER TABLE scadenze_promemoria DROP CONSTRAINT IF EXISTS scadenze_promemoria_ripeti_unita_check;
ALTER TABLE scadenze_promemoria ADD CONSTRAINT scadenze_promemoria_ripeti_unita_check
  CHECK (ripeti_unita IS NULL OR ripeti_unita IN ('giorni','settimane','mesi','anni'));

-- righe già presenti: converte i vecchi valori
UPDATE scadenze_promemoria SET ripeti_ogni = CASE ripeti WHEN 'mese' THEN 1 WHEN '3mesi' THEN 3 WHEN '6mesi' THEN 6 WHEN 'anno' THEN 1 END,
                               ripeti_unita = CASE ripeti WHEN 'anno' THEN 'anni' ELSE 'mesi' END
 WHERE ripeti IN ('mese','3mesi','6mesi','anno') AND ripeti_ogni IS NULL;
UPDATE scadenze_promemoria SET ripeti = 'si' WHERE ripeti IN ('mese','3mesi','6mesi','anno');
UPDATE scadenze_promemoria SET avviso_minuti = avviso_giorni * 1440 WHERE avviso_minuti IS NULL;
ALTER TABLE scadenze_promemoria ALTER COLUMN avviso_minuti SET DEFAULT 10080;

select count(*) as promemoria from scadenze_promemoria;
