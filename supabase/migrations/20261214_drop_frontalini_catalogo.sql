-- frontalini_catalogo migrato interamente in prodotti_catalogo (tabella vuota).
-- Nessuna vista, FK o funzione dipendente; il trigger updated_at viene rimosso con la tabella.
drop table if exists public.frontalini_catalogo;
