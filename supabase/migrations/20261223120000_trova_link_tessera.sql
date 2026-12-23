-- Link unico /mia-tessera: il cliente scrive cellulare e data di nascita e ottiene SOLO il link della sua tessera.
-- Restituisce null se i dati non corrispondono (con un piccolo ritardo contro i tentativi a raffica).
create or replace function public.trova_link_tessera(p_telefono text, p_nascita date)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_tel text := right(regexp_replace(coalesce(p_telefono, ''), '\D', '', 'g'), 9);
  v_link text;
begin
  if length(v_tel) < 8 or p_nascita is null then
    return null;
  end if;

  select case when t.slug is not null and t.slug <> '' then '/tessera/' || t.slug
              else '/pages/tessere/carta.html?t=' || t.token::text end
    into v_link
  from tessere t
  join clienti c on c.id = t.cliente_id
  where c.data_nascita = p_nascita
    and right(regexp_replace(coalesce(c.telefono, ''), '\D', '', 'g'), 9) = v_tel
    and t.attiva is not false
    and (coalesce(t.slug, '') <> '' or t.token is not null)
  order by t.ha_carta_digitale desc nulls last, t.data_emissione desc nulls last, t.created_at desc
  limit 1;

  if v_link is null then
    perform pg_sleep(1.5);
  end if;
  return v_link;
end;
$$;

revoke all on function public.trova_link_tessera(text, date) from public;
grant execute on function public.trova_link_tessera(text, date) to anon, authenticated;
