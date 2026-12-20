create extension if not exists pg_cron;
create extension if not exists pg_net;
create table prime_pass.qr_jobs(id uuid primary key default gen_random_uuid(), created_at timestamptz not null default now(),request_id bigint);
revoke all on prime_pass.qr_jobs from public,anon,authenticated;
create function public.prime_qr_job(nonce uuid) returns boolean language plpgsql security definer set search_path='' as $$
begin
 delete from prime_pass.qr_jobs where id=nonce and created_at>now()-interval '90 seconds';
 return found;
end $$;
revoke all on function public.prime_qr_job(uuid) from public,anon,authenticated;
grant execute on function public.prime_qr_job(uuid) to service_role;
create function prime_pass.qr_tick(probe boolean default false) returns bigint language plpgsql security invoker set search_path='' as $$
declare ticket uuid; rid bigint;
begin
 delete from prime_pass.qr_jobs where created_at<now()-interval '2 minutes';
 if not probe and not exists(select from prime_pass.wallet_cards w left join prime_pass.wallet_log l using(token)
  where w.email is not null and l.sent_at is null and coalesce(l.attempts,0)<4 and coalesce(l.retry_at,now())<=now()) then return null; end if;
 insert into prime_pass.qr_jobs default values returning id into ticket;
 select net.http_post(url:='https://iljpcjrzctsuluaiseww.supabase.co/functions/v1/prime-qr',
  headers:=jsonb_build_object('Content-Type','application/json','x-prime-job',ticket),
  body:=jsonb_build_object('probe',probe),timeout_milliseconds:=60000) into rid;
 update prime_pass.qr_jobs set request_id=rid where id=ticket;
 return rid;
end $$;
revoke all on function prime_pass.qr_tick(boolean) from public,anon,authenticated;
