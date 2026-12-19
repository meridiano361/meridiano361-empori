-- 19/12/2026: nazione del cliente. Compilata in automatico ("Italia") se la provincia è una sigla italiana,
-- altrimenti campo libero.
alter table public.clienti add column if not exists nazione text;

create or replace function public.m361_province_it() returns text[] language sql immutable as $$
  select array['AG','AL','AN','AO','AP','AQ','AR','AT','AV','BA','BG','BI','BL','BN','BO','BR','BS','BT','BZ','CA','CB','CE','CH','CL','CN','CO','CR','CS','CT','CZ','EN','FC','FE','FG','FI','FM','FR','GE','GO','GR','IM','IS','KR','LC','LE','LI','LO','LT','LU','MB','MC','ME','MI','MN','MO','MS','MT','NA','NO','NU','OR','PA','PC','PD','PE','PG','PI','PN','PO','PR','PT','PU','PV','PZ','RA','RC','RE','RG','RI','RM','RN','RO','SA','SI','SO','SP','SR','SS','SU','SV','TA','TE','TN','TO','TP','TR','TS','TV','UD','VA','VB','VC','VE','VI','VR','VT','VV']
$$;

-- backfill: provincia italiana → Italia
update public.clienti set nazione = 'Italia'
where nazione is null and upper(btrim(provincia)) = any(public.m361_province_it());

-- backfill: stessa città di un altro cliente con provincia italiana → Italia
update public.clienti c set nazione = 'Italia'
where c.nazione is null and coalesce(btrim(c.citta),'') <> ''
  and exists (select 1 from public.clienti x
              where lower(btrim(x.citta)) = lower(btrim(c.citta))
                and upper(btrim(x.provincia)) = any(public.m361_province_it()));
