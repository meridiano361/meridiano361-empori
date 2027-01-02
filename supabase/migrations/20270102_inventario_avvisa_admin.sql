-- 02/01/2027: notifica push agli admin quando nell'inventario ci sono prodotti da creare o collegare in anagrafica.
-- Prima la pagina cercava gli admin con ruolo='admin' e non trovava chi è admin per email (is_admin_user): la push non partiva.
-- Ora gli admin si prendono da m361_admin_ids() lato server.

-- Invio generico agli admin (usato dal trigger e dalla pagina Confronto Amshop)
create or replace function public.m361_avvisa_admin(p_titolo text, p_testo text, p_url text default '/')
returns void language plpgsql security definer set search_path = public as $$
declare _ids text[];
begin
  select array_agg(x) into _ids from public.m361_admin_ids() as x;
  if _ids is null or array_length(_ids, 1) = 0 then return; end if;
  perform net.http_post(
    url     := 'https://hsalynvxazxqtmsvjrzc.supabase.co/functions/v1/send-notification',
    headers := '{"Content-Type":"application/json","Authorization":"Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhzYWx5bnZ4YXp4cXRtc3ZqcnpjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc3MjQ3MjcsImV4cCI6MjA5MzMwMDcyN30.JW4nsMrrfuI8BTg4bn2v74seVJ-_prfxZ1PQp5T18a8","apikey":"eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhzYWx5bnZ4YXp4cXRtc3ZqcnpjIiwicm9sZSI6ImFub24iLCJpYXQiOjE3Nzc3MjQ3MjcsImV4cCI6MjA5MzMwMDcyN30.JW4nsMrrfuI8BTg4bn2v74seVJ-_prfxZ1PQp5T18a8"}'::jsonb,
    body    := jsonb_build_object('operatore_ids', to_jsonb(_ids), 'target', 'tutti', 'tipo', 'generali',
                                  'titolo', left(p_titolo, 120), 'testo', left(p_testo, 400), 'url', coalesce(p_url, '/'))
  );
end $$;
revoke execute on function public.m361_avvisa_admin(text, text, text) from public, anon;
grant execute on function public.m361_avvisa_admin(text, text, text) to authenticated;

-- Trigger: nuovo conteggio "NON IN APP" → avviso agli admin (una sola volta per prodotto e inventario)
create or replace function public.m361_inv_avvisa_da_creare()
returns trigger language plpgsql security definer set search_path = public as $$
declare s record; _n int; _bc text;
begin
  if new.prodotto_id is not null then return new; end if;
  -- già segnalato in questo inventario (stesso codice e barcode)? niente doppioni
  if exists (select 1 from inventario_righe r
             where r.sessione_id = new.sessione_id and r.id <> new.id and r.prodotto_id is null
               and coalesce(upper(r.codice_articolo),'') = coalesce(upper(new.codice_articolo),'')
               and coalesce(upper(r.codice_barre),'') = coalesce(upper(new.codice_barre),'')) then
    return new;
  end if;
  select id, emporio, titolo into s from inventario_sessioni where id = new.sessione_id;
  select count(distinct coalesce(upper(codice_articolo),'') || '|' || coalesce(upper(codice_barre),'')) into _n
    from inventario_righe where sessione_id = new.sessione_id and prodotto_id is null;
  _bc := case when new.codice_barre is not null and new.codice_barre <> '' then 'barcode ' || new.codice_barre
              when new.barcode_stato = 'non_esiste' then 'senza barcode' else 'barcode non trovato' end;
  perform public.m361_avvisa_admin(
    '📦 Inventario ' || coalesce(s.emporio, '') || ': prodotto da creare o collegare',
    coalesce(new.operatore, 'Un operatore') || ' ha contato un prodotto che non è in anagrafica: '
      || coalesce(new.descrizione, 'senza nome') || ' · codice ' || coalesce(new.codice_articolo, '—') || ' · ' || _bc
      || case when _n > 1 then '. In questo inventario sono ' || _n || ' da sistemare.' else '.' end
      || ' Crealo in anagrafica o, se esiste già con un codice scritto male, collegalo.',
    '/pages/inventario/sessione.html?id=' || new.sessione_id || '#dacreare');
  return new;
end $$;

drop trigger if exists trg_inv_avvisa_da_creare on public.inventario_righe;
create trigger trg_inv_avvisa_da_creare after insert on public.inventario_righe
  for each row execute function public.m361_inv_avvisa_da_creare();

select json_build_object('admin', (select json_agg(x) from public.m361_admin_ids() x),
  'trigger', (select count(*) from information_schema.triggers where trigger_name = 'trg_inv_avvisa_da_creare'));
