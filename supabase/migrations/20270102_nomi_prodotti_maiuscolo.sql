-- Nomi dei prodotti sempre in MAIUSCOLO (anagrafica e altre sezioni), con copia dei valori originali

-- 1) copia di sicurezza dei valori originali (solo quelli che cambiano)
create table if not exists public.backup_maiuscole_prodotti (
  tabella text, colonna text, riga_id text, valore text, salvato_at timestamptz default now()
);

-- 2) funzione generica: il nome della colonna è il parametro del trigger
create or replace function public.m361_maiuscolo()
returns trigger language plpgsql as $$
declare col text := tg_argv[0]; v text;
begin
  v := to_jsonb(new) ->> col;
  if v is not null and v <> upper(v) then
    new := jsonb_populate_record(new, jsonb_build_object(col, upper(v)));
  end if;
  return new;
end $$;

do $$
declare
  r record;
  elenco text[][] := array[
    ['prodotti_catalogo','descrizione'],
    ['inventario_righe','descrizione'],
    ['inventario_amshop','descrizione'],
    ['listini_voci','descrizione'],
    ['prezzi_da_fare','descrizione'],
    ['prodotti_scadenza','descrizione'],
    ['preordini_righe','prodotto'],
    ['rifornimento_catalogo','description'],
    ['rifornimento_proposte_righe','description'],
    ['saldi_prodotti','nome_prodotto'],
    ['benessere_prodotti','descrizione'],
    ['benessere_proposte_righe','descrizione']
  ];
  i int; t text; c text;
begin
  for i in 1 .. array_length(elenco, 1) loop
    t := elenco[i][1]; c := elenco[i][2];
    execute format('insert into public.backup_maiuscole_prodotti (tabella, colonna, riga_id, valore)
                    select %L, %L, id::text, %I from public.%I where %I <> upper(%I)', t, c, c, t, c, c);
    execute format('drop trigger if exists m361_maiuscolo_%s on public.%I', c, t);
    execute format('create trigger m361_maiuscolo_%s before insert or update on public.%I
                    for each row execute function public.m361_maiuscolo(%L)', c, t, c);
    execute format('update public.%I set %I = upper(%I) where %I <> upper(%I)', t, c, c, c, c);
  end loop;
end $$;

select json_build_object(
  'prova_accenti', upper('caffè tè perù bambù'),
  'salvati_in_backup', (select count(*) from public.backup_maiuscole_prodotti),
  'ancora_minuscole_catalogo', (select count(*) from prodotti_catalogo where descrizione <> upper(descrizione)),
  'esempi', (select json_agg(descrizione) from (select descrizione from prodotti_catalogo where descrizione ~ '[ÀÈÉÌÒÙ]' limit 5) s)
);
