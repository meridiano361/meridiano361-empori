-- 20/12/2026: elenco id degli admin (stessa definizione di is_admin_user / m361_check_db_size).
-- Usato da send-notification: con la sola chiave pubblica si possono notificare SOLO gli admin.
create or replace function public.m361_admin_ids() returns setof text
language sql stable security definer set search_path = public as $$
  select id::text from operatori
  where coalesce(attivo, true) = true
    and (ruolo = 'admin'
         or lower(email) in (select lower(m[1]) from regexp_matches(pg_get_functiondef('public.is_admin_user'::regproc),
                             '''([^'']+@[^'']+)''', 'g') as m));
$$;
revoke execute on function public.m361_admin_ids() from public, anon, authenticated;
