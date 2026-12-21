-- 21/12/2026: confronto inventario con le giacenze esportate da Amshop
-- Giacenze Amshop importate per un inventario (file "listino" esportato da Amshop)
create table if not exists public.inventario_amshop (
  id           bigint generated always as identity primary key,
  sessione_id  bigint not null references public.inventario_sessioni(id) on delete cascade,
  codice       text,
  barcode      text,
  descrizione  text,
  giacenza     numeric not null default 0,
  prezzo       numeric,
  created_at   timestamptz not null default now()
);
create index if not exists inventario_amshop_sess on public.inventario_amshop (sessione_id);

alter table public.inventario_sessioni add column if not exists amshop_import_at timestamptz;
alter table public.inventario_sessioni add column if not exists amshop_import_da text;
alter table public.inventario_sessioni add column if not exists amshop_file      text;

-- Stato di ogni differenza: zero confermato (prodotto non trovato dopo verifica), inserito in Amshop
create table if not exists public.inventario_diff (
  id              bigint generated always as identity primary key,
  sessione_id     bigint not null references public.inventario_sessioni(id) on delete cascade,
  chiave          text not null,
  zero_confermato boolean not null default false,
  inserito        boolean not null default false,
  updated_at      timestamptz not null default now(),
  updated_by      text,
  unique (sessione_id, chiave)
);

alter table public.inventario_amshop enable row level security;
alter table public.inventario_diff   enable row level security;
drop policy if exists inventario_amshop_auth on public.inventario_amshop;
create policy inventario_amshop_auth on public.inventario_amshop for all to authenticated
  using (public.is_active_operatore()) with check (public.is_active_operatore());
drop policy if exists inventario_diff_auth on public.inventario_diff;
create policy inventario_diff_auth on public.inventario_diff for all to authenticated
  using (public.is_active_operatore()) with check (public.is_active_operatore());
