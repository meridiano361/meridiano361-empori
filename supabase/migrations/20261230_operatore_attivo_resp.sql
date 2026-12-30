-- Il responsabile del personale può attivare/disattivare gli operatori del proprio emporio
create or replace function public.imposta_operatore_attivo(p_id uuid, p_attivo boolean)
returns boolean
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_me operatori%rowtype;
  v_emp text;
begin
  select * into v_me from operatori
   where (auth_id = auth.uid() or email = auth.jwt()->>'email') and attivo = true
   limit 1;
  if v_me.id is null then raise exception 'Utente non riconosciuto'; end if;
  if v_me.id = p_id then raise exception 'Non puoi disattivare te stesso'; end if;
  select emporio into v_emp from operatori where id = p_id;
  if v_emp is null then raise exception 'Operatore non trovato'; end if;
  if not (is_admin_user() or (coalesce(v_me.is_resp_personale, false) and lower(v_emp) = lower(v_me.emporio))) then
    raise exception 'Solo il responsabile del personale di questo emporio può farlo';
  end if;
  update operatori set attivo = p_attivo where id = p_id;
  return true;
end;
$$;

revoke all on function public.imposta_operatore_attivo(uuid, boolean) from public, anon;
grant execute on function public.imposta_operatore_attivo(uuid, boolean) to authenticated;
