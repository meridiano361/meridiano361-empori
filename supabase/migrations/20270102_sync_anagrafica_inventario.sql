-- 02/01/2027: correggendo codice / barcode / nome in anagrafica, si aggiornano anche i conteggi
-- degli inventari APERTI collegati a quel prodotto (il confronto con Amshop usa il codice del conteggio).
-- Gli inventari chiusi restano com'erano (storico).
create or replace function public.m361_sync_anag_inventario()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.codice is distinct from old.codice or new.barcode is distinct from old.barcode or new.descrizione is distinct from old.descrizione then
    update inventario_righe r
       set codice_articolo = new.codice, codice_barre = new.barcode, descrizione = new.descrizione
     where r.prodotto_id = new.id
       and r.sessione_id in (select id from inventario_sessioni where coalesce(stato, 'aperto') <> 'chiuso');
  end if;
  return new;
end $$;

drop trigger if exists trg_sync_anag_inventario on public.prodotti_catalogo;
create trigger trg_sync_anag_inventario after update on public.prodotti_catalogo
  for each row execute function public.m361_sync_anag_inventario();

-- riallineo subito i conteggi degli inventari aperti
with u as (
  update inventario_righe r
     set codice_articolo = p.codice, codice_barre = p.barcode, descrizione = p.descrizione
    from prodotti_catalogo p
   where p.id = r.prodotto_id
     and r.sessione_id in (select id from inventario_sessioni where coalesce(stato, 'aperto') <> 'chiuso')
     and (coalesce(upper(r.codice_articolo),'') <> coalesce(upper(p.codice),'')
          or coalesce(upper(r.codice_barre),'') <> coalesce(upper(p.barcode),''))
  returning r.id)
select json_build_object('riallineati', (select count(*) from u));
