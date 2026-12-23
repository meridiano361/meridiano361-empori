-- Tessera cointestata (es. marito e moglie): una tessera, timbri condivisi, due clienti.
alter table public.tessere add column if not exists cointestatario_id bigint references public.clienti(id) on delete set null;
create index if not exists tessere_cointestatario_idx on public.tessere(cointestatario_id);

-- La tessera digitale mostra anche il nome del cointestatario
CREATE OR REPLACE FUNCTION public.get_tessera_pubblica(p_token text DEFAULT NULL::text, p_slug text DEFAULT NULL::text)
 RETURNS json
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  SELECT json_build_object(
    'id',                       t.id,
    'token',                    t.token,
    'slug',                     t.slug,
    'codice_tessera',           t.codice_tessera,
    'tipo',                     t.tipo,
    'timbri_attuali',           t.timbri_attuali,
    'timbri_omaggio',           t.timbri_omaggio,
    'timbri_cartacea',          t.timbri_cartacea,
    'cicli_completati',         t.cicli_completati,
    'saldo_sconto',             t.saldo_sconto,
    'totale_spesa',             t.totale_spesa,
    'cliente_id',               t.cliente_id,
    'emporio',                  t.emporio,
    'created_at',               t.created_at,
    'updated_at',               t.updated_at,
    'nome',                     c.nome,
    'cognome',                  c.cognome,
    'data_nascita',             c.data_nascita,
    'citta',                    c.citta,
    'provincia',                c.provincia,
    'telefono',                 c.telefono,
    'email',                    c.email,
    'co_nome',                  c2.nome,
    'co_cognome',               c2.cognome,
    'sconto_compleanno_anno',   t.sconto_compleanno_anno,
    'sconti_compleanno_totali', t.sconti_compleanno_totali,
    'sconti_tessera_usati', (
      SELECT COUNT(*) FROM tessere_sconti s
      WHERE s.tessera_id = t.id AND s.tipo = 'tessera'
    ),
    'sconti_tessera_list', (
      SELECT COALESCE(
        json_agg(
          json_build_object('data', s.data_utilizzo, 'valore', s.valore_sconto)
          ORDER BY s.data_utilizzo DESC
        ),
        '[]'::json
      )
      FROM tessere_sconti s
      WHERE s.tessera_id = t.id AND s.tipo = 'tessera'
    ),
    'sconti_compleanno_list', (
      SELECT COALESCE(
        json_agg(
          json_build_object('data', s.data_utilizzo, 'valore', s.valore_sconto)
          ORDER BY s.data_utilizzo DESC
        ),
        '[]'::json
      )
      FROM tessere_sconti s
      WHERE s.tessera_id = t.id AND s.tipo = 'compleanno'
    ),
    'movimenti_list', (
      SELECT COALESCE(
        json_agg(
          json_build_object(
            'data',    m.created_at,
            'importo', m.importo,
            'timbri',  m.timbri_aggiunti,
            'sconto',  m.sconto_generato
          )
          ORDER BY m.created_at DESC
        ),
        '[]'::json
      )
      FROM (
        SELECT created_at, importo, timbri_aggiunti, sconto_generato
        FROM movimenti_tessera
        WHERE tessera_id = t.id
        ORDER BY created_at DESC
        LIMIT 200
      ) m
    ),
    'cicli_list', (
      SELECT COALESCE(
        json_agg(
          json_build_object('ciclo', cl.ciclo_numero, 'data', cl.completato_at)
          ORDER BY cl.completato_at DESC
        ),
        '[]'::json
      )
      FROM tessere_cicli_log cl
      WHERE cl.tessera_id = t.id
    )
  )
  FROM tessere t
  JOIN clienti c ON c.id = t.cliente_id
  LEFT JOIN clienti c2 ON c2.id = t.cointestatario_id
  WHERE
    (p_token IS NOT NULL AND t.token = p_token::uuid)
    OR
    (p_slug IS NOT NULL AND t.slug = p_slug)
  LIMIT 1;
$function$;

-- Link unico /mia-tessera: funziona anche con cellulare e data di nascita del cointestatario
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
  join clienti c on c.id = t.cliente_id or c.id = t.cointestatario_id
  where c.data_nascita = p_nascita
    and right(regexp_replace(coalesce(c.telefono, ''), '\D', '', 'g'), 9) = v_tel
    and t.attiva is not false
    and (coalesce(t.slug, '') <> '' or t.token is not null)
  order by (c.id = t.cliente_id) desc, t.ha_carta_digitale desc nulls last, t.data_emissione desc nulls last, t.created_at desc
  limit 1;

  if v_link is null then
    perform pg_sleep(1.5);
  end if;
  return v_link;
end;
$$;

revoke all on function public.trova_link_tessera(text, date) from public;
grant execute on function public.trova_link_tessera(text, date) to anon, authenticated;
