-- Keep demonstrations out of older deployed consoles as well.
begin;
do $$ begin
 if to_regprocedure('public.prime_pass_execute_including_tests(uuid,text,jsonb)') is null then
  alter function public.prime_pass_execute(uuid,text,jsonb) rename to prime_pass_execute_including_tests;
 end if;
end $$;
revoke all on function public.prime_pass_execute_including_tests(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.prime_pass_execute_including_tests(uuid,text,jsonb) to service_role;

create or replace function public.prime_pass_execute(p_actor uuid,p_action text,p_data jsonb default '{}')
returns jsonb language plpgsql security invoker set search_path='' as $$
declare result jsonb; collection text;
begin
 result:=public.prime_pass_execute_including_tests(p_actor,p_action,p_data);
 if p_action='snapshot' then
  foreach collection in array array['companies','contracts','beneficiaries','claims','cryo','audit'] loop
   result:=jsonb_set(result,array[collection],coalesce((select jsonb_agg(item) from jsonb_array_elements(result->collection) item
    where not exists(select 1 from prime_pass.companies c where c.is_test and c.id=(item->>case when collection='companies' then 'id' else 'company_id' end)::uuid)),'[]'::jsonb));
  end loop;
 end if;
 return result;
end $$;
revoke all on function public.prime_pass_execute(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.prime_pass_execute(uuid,text,jsonb) to service_role;

create or replace function public.prime_pass_test_snapshot(p_actor uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from prime_pass.accounts where user_id=p_actor and active and role='prime_admin') then
  raise exception 'Action réservée à Prime';
 end if;
 return public.prime_pass_execute_including_tests(p_actor,'snapshot','{}');
end $$;
revoke all on function public.prime_pass_test_snapshot(uuid) from public,anon,authenticated;
grant execute on function public.prime_pass_test_snapshot(uuid) to service_role;
commit;
