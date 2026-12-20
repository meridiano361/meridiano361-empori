-- 20/12/2026: Inventario con zone e conteggi per operatore
-- Inventario (= ex "sessione"): stato aperto/chiuso, titolo, chi l'ha creato/chiuso
alter table public.inventario_sessioni add column if not exists titolo    text;
alter table public.inventario_sessioni add column if not exists stato     text not null default 'aperto';
alter table public.inventario_sessioni add column if not exists creato_da text;
alter table public.inventario_sessioni add column if not exists chiuso_at timestamptz;
alter table public.inventario_sessioni add column if not exists chiuso_da text;

-- Zone del negozio, per emporio (riusabili negli inventari successivi)
create table if not exists public.inventario_zone (
  id          bigint generated always as identity primary key,
  emporio     text not null,
  nome        text not null,
  created_at  timestamptz not null default now(),
  created_by  text
);
create unique index if not exists inventario_zone_emp_nome on public.inventario_zone (emporio, lower(btrim(nome)));

-- Avanzamento di ogni zona dentro un inventario (in corso / completata, da chi e quando)
create table if not exists public.inventario_zone_lavoro (
  id             bigint generated always as identity primary key,
  sessione_id    bigint not null references public.inventario_sessioni(id) on delete cascade,
  zona_id        bigint not null references public.inventario_zone(id) on delete cascade,
  stato          text not null default 'in_corso',
  iniziata_at    timestamptz not null default now(),
  iniziata_da    text,
  completata_at  timestamptz,
  completata_da  text,
  unique (sessione_id, zona_id)
);

-- Ogni conteggio: zona, operatore, prodotto dell'anagrafica
alter table public.inventario_righe add column if not exists zona_id     bigint references public.inventario_zone(id) on delete set null;
alter table public.inventario_righe add column if not exists operatore   text;
alter table public.inventario_righe add column if not exists prodotto_id bigint;

alter table public.inventario_zone        enable row level security;
alter table public.inventario_zone_lavoro enable row level security;
drop policy if exists inventario_zone_auth on public.inventario_zone;
create policy inventario_zone_auth on public.inventario_zone for all to authenticated
  using (public.is_active_operatore()) with check (public.is_active_operatore());
drop policy if exists inventario_zone_lavoro_auth on public.inventario_zone_lavoro;
create policy inventario_zone_lavoro_auth on public.inventario_zone_lavoro for all to authenticated
  using (public.is_active_operatore()) with check (public.is_active_operatore());

-- cancellando un inventario si cancellano anche i suoi conteggi
do $$ begin
  if not exists (select 1 from pg_constraint where conrelid='public.inventario_righe'::regclass and contype='f' and conname='inventario_righe_sessione_fk') then
    begin
      alter table public.inventario_righe add constraint inventario_righe_sessione_fk
        foreign key (sessione_id) references public.inventario_sessioni(id) on delete cascade;
    exception when others then null;
    end;
  end if;
end $$;
