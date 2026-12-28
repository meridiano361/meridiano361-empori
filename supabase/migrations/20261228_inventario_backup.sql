-- Backup automatico dell'inventario ogni 30 minuti (solo inventari aperti, solo se qualcosa è cambiato)
create table if not exists public.inventario_backup (
  id           bigserial primary key,
  sessione_id  bigint not null references public.inventario_sessioni(id) on delete cascade,
  created_at   timestamptz not null default now(),
  n_righe      int not null,
  pezzi        numeric,
  hash         text not null,
  righe        jsonb not null,   -- copia di inventario_righe della sessione
  zone_lavoro  jsonb not null,   -- copia di inventario_zone_lavoro (stato delle zone)
  diff         jsonb not null    -- copia di inventario_diff (verifiche differenze)
);
create index if not exists inventario_backup_sess on public.inventario_backup (sessione_id, created_at desc);

-- Nessuna policy: leggibile solo lato server (service role / SQL), non dall'app
alter table public.inventario_backup enable row level security;

create or replace function public.inventario_backup_run()
returns int language plpgsql security definer set search_path = public as $$
declare
  s record; v_righe jsonb; v_zone jsonb; v_diff jsonb; v_hash text; v_last text; n int := 0;
begin
  for s in select id from inventario_sessioni where coalesce(stato, 'aperto') <> 'chiuso' loop
    select coalesce(jsonb_agg(to_jsonb(r) order by r.id), '[]') into v_righe from inventario_righe r where r.sessione_id = s.id;
    select coalesce(jsonb_agg(to_jsonb(z) order by z.id), '[]') into v_zone  from inventario_zone_lavoro z where z.sessione_id = s.id;
    select coalesce(jsonb_agg(to_jsonb(d) order by d.id), '[]') into v_diff  from inventario_diff d where d.sessione_id = s.id;
    v_hash := md5(v_righe::text || v_zone::text || v_diff::text);
    select hash into v_last from inventario_backup where sessione_id = s.id order by created_at desc limit 1;
    if v_last is distinct from v_hash and jsonb_array_length(v_righe) > 0 then
      insert into inventario_backup (sessione_id, n_righe, pezzi, hash, righe, zone_lavoro, diff)
      values (s.id, jsonb_array_length(v_righe),
              (select coalesce(sum(quantita), 0) from inventario_righe where sessione_id = s.id),
              v_hash, v_righe, v_zone, v_diff);
      n := n + 1;
      -- tieni gli ultimi 100 backup per inventario (oltre 2 giorni di conta)
      delete from inventario_backup
       where sessione_id = s.id
         and id not in (select id from inventario_backup where sessione_id = s.id order by created_at desc limit 100);
    end if;
  end loop;
  return n;
end $$;

revoke all on function public.inventario_backup_run() from public, anon, authenticated;

select cron.unschedule('m361-inventario-backup') where exists (select 1 from cron.job where jobname = 'm361-inventario-backup');
select cron.schedule('m361-inventario-backup', '*/30 * * * *', $$select public.inventario_backup_run()$$);
