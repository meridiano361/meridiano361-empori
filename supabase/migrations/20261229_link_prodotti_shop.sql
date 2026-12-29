-- Link automatici ai prodotti sui siti shop.meridiano361.it e on-earth.it
-- prodotti_catalogo.sito_url          = link shop.meridiano361.it
-- prodotti_catalogo.sito_url_onearth  = link on-earth.it
alter table public.prodotti_catalogo add column if not exists sito_url_onearth text;

-- Prodotti presenti sui due siti (dalla sitemap) con i loro codici articolo (SKU delle varianti)
create table if not exists public.shop_prodotti (
  shop        text not null,            -- 'm361' | 'onearth'
  handle      text not null,
  url         text not null,
  lastmod     timestamptz,
  skus        text[] not null default '{}',
  titolo      text,
  checked_at  timestamptz,              -- quando sono stati letti gli SKU
  primary key (shop, handle)
);
create index if not exists shop_prodotti_skus on public.shop_prodotti using gin (skus);
alter table public.shop_prodotti enable row level security;
drop policy if exists shop_prodotti_read on public.shop_prodotti;
create policy shop_prodotti_read on public.shop_prodotti for select to authenticated using (true);

-- Aggiorna i link in anagrafica abbinando codice articolo = SKU
create or replace function public.aggiorna_link_prodotti()
returns json language plpgsql security definer set search_path = public as $$
declare n_m361 int; n_oe int; c_m361 int; c_oe int;
begin
  with s as (
    select distinct on (sku) sku, url from (
      select upper(btrim(x)) sku, p.url, p.handle from shop_prodotti p, unnest(p.skus) x where p.shop = 'm361' and btrim(x) <> ''
    ) t order by sku, handle
  )
  update prodotti_catalogo c set sito_url = s.url
    from s where upper(btrim(c.codice)) = s.sku and c.sito_url is distinct from s.url;
  get diagnostics n_m361 = row_count;

  with s as (
    select distinct on (sku) sku, url from (
      select upper(btrim(x)) sku, p.url, p.handle from shop_prodotti p, unnest(p.skus) x where p.shop = 'onearth' and btrim(x) <> ''
    ) t order by sku, handle
  )
  update prodotti_catalogo c set sito_url_onearth = s.url
    from s where upper(btrim(c.codice)) = s.sku and c.sito_url_onearth is distinct from s.url;
  get diagnostics n_oe = row_count;

  -- Toglie i link a pagine che non esistono più sul sito (solo se la sitemap del sito è stata letta)
  c_m361 := 0; c_oe := 0;
  if (select count(*) from shop_prodotti where shop = 'm361') > 200 then
    update prodotti_catalogo c set sito_url = null
     where c.sito_url ilike '%shop.meridiano361.it/products/%'
       and not exists (select 1 from shop_prodotti p where p.shop = 'm361'
                        and p.handle = split_part(split_part(c.sito_url, '/products/', 2), '?', 1));
    get diagnostics c_m361 = row_count;
  end if;
  if (select count(*) from shop_prodotti where shop = 'onearth') > 200 then
    update prodotti_catalogo c set sito_url_onearth = null
     where c.sito_url_onearth ilike '%on-earth.it/products/%'
       and not exists (select 1 from shop_prodotti p where p.shop = 'onearth'
                        and p.handle = split_part(split_part(c.sito_url_onearth, '/products/', 2), '?', 1));
    get diagnostics c_oe = row_count;
  end if;

  return json_build_object('link_m361_aggiornati', n_m361, 'link_onearth_aggiornati', n_oe,
                           'link_m361_tolti', c_m361, 'link_onearth_tolti', c_oe);
end $$;
revoke all on function public.aggiorna_link_prodotti() from public, anon, authenticated;
