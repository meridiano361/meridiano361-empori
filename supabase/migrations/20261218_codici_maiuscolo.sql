-- 18/12/2026: codice e barcode dei prodotti sempre in MAIUSCOLO e senza spazi ai lati,
-- da qualunque pagina vengano salvati (anagrafica, frontalini, import Excel, ecc.).
create or replace function public.m361_prodotti_codici_maiuscolo()
returns trigger language plpgsql as $$
begin
  if new.codice  is not null then new.codice  := upper(btrim(new.codice));  end if;
  if new.barcode is not null then new.barcode := upper(btrim(new.barcode)); end if;
  return new;
end $$;

drop trigger if exists trg_prodotti_codici_maiuscolo on public.prodotti_catalogo;
create trigger trg_prodotti_codici_maiuscolo
  before insert or update of codice, barcode on public.prodotti_catalogo
  for each row execute function public.m361_prodotti_codici_maiuscolo();

-- allinea eventuali righe esistenti (al 18/12 nessuna)
update public.prodotti_catalogo set codice = upper(btrim(codice)) where codice <> upper(btrim(codice));
update public.prodotti_catalogo set barcode = upper(btrim(barcode)) where barcode <> upper(btrim(barcode));
