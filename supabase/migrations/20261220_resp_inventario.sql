-- 20/12/2026: nuova figura "Responsabile inventario" negli operatori
alter table public.operatori add column if not exists is_resp_inventario boolean not null default false;
