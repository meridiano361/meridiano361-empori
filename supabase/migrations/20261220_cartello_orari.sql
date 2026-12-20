-- 20/12/2026: cartello ORARI da vetrina, uno per emporio (giorni/fasce orarie, note, loghi scelti)
create table if not exists public.m361_cartello_orari (
  emporio     text primary key,
  config      jsonb not null default '{}'::jsonb,
  updated_at  timestamptz not null default now(),
  updated_by  text
);
alter table public.m361_cartello_orari enable row level security;
drop policy if exists m361_cartello_orari_rw on public.m361_cartello_orari;
create policy m361_cartello_orari_rw on public.m361_cartello_orari
  for all to authenticated using (true) with check (true);
revoke all on public.m361_cartello_orari from anon;
