-- Demonstration companies have no Auth account or subscription.
begin;
alter table prime_pass.companies add column if not exists is_test boolean not null default false;
alter table prime_pass.companies add column if not exists test_appointment text not null default '' check(length(test_appointment)<=500);

create or replace function public.prime_pass_tests(p_actor uuid,p_action text,p_data jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare co prime_pass.companies; rid uuid; today date := (now() at time zone 'Europe/Paris')::date;
begin
 if not exists(select 1 from prime_pass.accounts where user_id=p_actor and active and role='prime_admin') then
  raise exception 'Action réservée à Prime';
 end if;
 if p_action='create' then
  rid:=(p_data->>'request_id')::uuid;
  if rid is null then raise exception 'Identifiant requis'; end if;
  perform pg_advisory_xact_lock(hashtextextended('prime_pass_test:'||rid::text,0));
  select * into co from prime_pass.companies where request_id=rid;
  if co.id is not null then
   if not co.is_test then raise exception 'Identifiant déjà utilisé'; end if;
   return jsonb_build_object('ok',true,'company',to_jsonb(co));
  end if;
  insert into prime_pass.companies(name,contact_name,email,phone,request_id,is_test,test_appointment)
   values(trim(p_data->>'name'),coalesce(nullif(trim(p_data->>'contact_name'),''),'Contact de démonstration'),
    'test-'||rid::text||'@demo.invalid','Non renseigné',rid,true,coalesce(p_data->>'test_appointment','')) returning * into co;
  insert into prime_pass.contracts(company_id,starts_on,ends_on,daily_rights,discount,paid_amount)
   values(co.id,today,today+365,coalesce((p_data->>'daily_rights')::integer,2),'free',0);
  insert into prime_pass.beneficiaries(company_id,first_name,last_name)
   values(co.id,'Alex','Démonstration'),(co.id,'Camille','Démonstration'),(co.id,'Morgan','Démonstration');
 elsif p_action='reset' then
  select * into co from prime_pass.companies where id=(p_data->>'company_id')::uuid for update;
  if co.id is null or not co.is_test then raise exception 'Cette action exige une entreprise test'; end if;
  delete from prime_pass.claims where company_id=co.id;
  delete from prime_pass.cryo where company_id=co.id;
 else raise exception 'Action inconnue'; end if;
 insert into prime_pass.audit(company_id,actor_id,action,detail)
  values(co.id,p_actor,'test_'||p_action,jsonb_build_object('name',co.name));
 return jsonb_build_object('ok',true,'company',to_jsonb(co));
end $$;
revoke all on function public.prime_pass_tests(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.prime_pass_tests(uuid,text,jsonb) to service_role;
commit;
