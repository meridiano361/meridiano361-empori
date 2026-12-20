-- 20/12/2026: password TEMPORANEE impostate dall'admin (creazione accesso / reset), visibili solo agli admin.
-- Vengono cancellate automaticamente appena l'utente cambia la propria password.
-- Le password scelte dagli utenti NON vengono mai salvate (Supabase conserva solo l'hash).
create table if not exists public.m361_password_temporanee (
  email        text primary key,
  password     text not null,
  impostata_at timestamptz not null default now()
);
alter table public.m361_password_temporanee enable row level security;
drop policy if exists m361_pwtemp_admin on public.m361_password_temporanee;
create policy m361_pwtemp_admin on public.m361_password_temporanee
  for all to authenticated using (public.is_admin_user()) with check (public.is_admin_user());
revoke all on public.m361_password_temporanee from anon;

-- quando cambia la password su auth.users → la temporanea non vale più: cancellala
create or replace function public.m361_pw_cambiata() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.encrypted_password is distinct from old.encrypted_password then
    delete from public.m361_password_temporanee where lower(email) = lower(new.email);
  end if;
  return new;
end $$;
revoke execute on function public.m361_pw_cambiata() from public, anon, authenticated;
drop trigger if exists m361_pw_cambiata on auth.users;
create trigger m361_pw_cambiata after update of encrypted_password on auth.users
  for each row execute function public.m361_pw_cambiata();
