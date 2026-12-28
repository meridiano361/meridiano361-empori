-- Zone inventario: il nome ha sempre l'iniziale maiuscola (es. "cassetto 1" -> "Cassetto 1")
create or replace function public.inventario_zone_iniziale_maiuscola()
returns trigger language plpgsql as $$
begin
  new.nome := btrim(new.nome);
  if new.nome <> '' then
    new.nome := upper(left(new.nome, 1)) || substr(new.nome, 2);
  end if;
  return new;
end $$;

drop trigger if exists trg_inventario_zone_maiuscola on public.inventario_zone;
create trigger trg_inventario_zone_maiuscola
  before insert or update of nome on public.inventario_zone
  for each row execute function public.inventario_zone_iniziale_maiuscola();

-- Sistema le zone già esistenti
update public.inventario_zone
   set nome = nome
 where nome <> upper(left(btrim(nome), 1)) || substr(btrim(nome), 2);
