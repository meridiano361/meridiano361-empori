-- Scadenze → Promemoria: cose con una scadenza che non sono prodotti
-- (es. ritiro permesso furgone, gommista, revisione, rinnovi, pagamenti).
CREATE TABLE IF NOT EXISTS scadenze_promemoria (
  id              uuid DEFAULT gen_random_uuid() PRIMARY KEY,
  emporio         text NOT NULL,
  titolo          text NOT NULL,
  scadenza        date NOT NULL,
  note            text,
  ripeti          text NOT NULL DEFAULT 'no' CHECK (ripeti IN ('no','mese','3mesi','6mesi','anno')),
  avviso_giorni   integer NOT NULL DEFAULT 7,      -- quanti giorni prima avvisare
  fatto           boolean NOT NULL DEFAULT false,
  fatto_at        timestamptz,
  fatto_da        text,
  notif_avviso_at timestamptz,                     -- avviso "tra N giorni" inviato
  notif_giorno_at timestamptz,                     -- avviso "scade oggi" inviato
  operatore_nome  text,
  created_at      timestamptz DEFAULT now(),
  updated_at      timestamptz DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_spm_emporio  ON scadenze_promemoria (emporio);
CREATE INDEX IF NOT EXISTS idx_spm_scadenza ON scadenze_promemoria (scadenza) WHERE NOT fatto;

-- solo chi ha fatto l'accesso all'app
ALTER TABLE scadenze_promemoria ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS scadenze_promemoria_auth ON scadenze_promemoria;
CREATE POLICY scadenze_promemoria_auth ON scadenze_promemoria
  FOR ALL TO authenticated USING (true) WITH CHECK (true);
GRANT SELECT, INSERT, UPDATE, DELETE ON scadenze_promemoria TO authenticated;
