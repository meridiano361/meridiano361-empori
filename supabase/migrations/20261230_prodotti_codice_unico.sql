-- Anagrafica prodotti: lo stesso nome può valere per prodotti diversi (es. varianti con codice e prezzo diversi,
-- "PORTAUOVO INVITO CERAMICA THIMI" HUBM340002916 e HUBM340002917). Il doppione vero è lo stesso codice.
DROP INDEX IF EXISTS prodotti_catalogo_descrizione_unique;
CREATE UNIQUE INDEX IF NOT EXISTS prodotti_catalogo_codice_unique
  ON prodotti_catalogo (upper(trim(codice)))
  WHERE coalesce(trim(codice), '') <> '';
