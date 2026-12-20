create table prime_pass.mobile_cards(
 card uuid primary key, device uuid not null unique default gen_random_uuid(),
 invitation bytea, until_at timestamptz, pub text, code uuid unique, expires timestamptz);
create table prime_pass.mobile_requests(nonce uuid primary key, created timestamptz default clock_timestamp());
revoke all on prime_pass.mobile_cards,prime_pass.mobile_requests from public,anon,authenticated;

create function public.mobile_invite(p_card uuid,p_ticket uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare secret text:=gen_random_uuid()::text||gen_random_uuid()::text; m prime_pass.mobile_cards;
begin
 if not exists(select from prime_pass.wallet_log l join prime_pass.wallet_cards c on c.token=l.token
 where l.token=p_card and l.lease=p_ticket and l.retry_at>clock_timestamp()) then return null; end if;
 insert into prime_pass.mobile_cards(card,invitation,until_at)
 values(p_card,sha256(convert_to(secret,'UTF8')),clock_timestamp()+interval '48 hours')
 on conflict(card) do update set invitation=case when mobile_cards.pub is null then excluded.invitation end,
 until_at=case when mobile_cards.pub is null then excluded.until_at end returning * into m;
 return jsonb_build_object('id',m.device,'secret',case when m.pub is null then secret end);
end $$;

-- Only the edge service can call this after verifying proof of possession.
create function public.mobile_issue(p_id uuid,p_secret text,p_pub text,p_nonce uuid,p_time bigint) returns uuid
language plpgsql security definer set search_path='' as $$
declare m prime_pass.mobile_cards; t timestamptz:=clock_timestamp(); r uuid;
begin
 if abs(extract(epoch from t)*1000-p_time)>30000 or p_pub is null or length(p_pub)<>88 then return null; end if;
 select * into m from prime_pass.mobile_cards where device=p_id for update;
 if not found or not exists(select from prime_pass.wallet_cards where token=m.card) then return null; end if;
 if m.pub is null then
  if m.until_at is null or m.until_at<=t or m.invitation is distinct from sha256(convert_to(coalesce(p_secret,''),'UTF8')) then return null; end if;
 elsif m.pub<>p_pub then return null;
 end if;
 delete from prime_pass.mobile_requests where created<t-interval '2 minutes';
 insert into prime_pass.mobile_requests(nonce) values(p_nonce) on conflict do nothing;
 if not found then return null; end if;
 update prime_pass.mobile_cards set invitation=null,until_at=null,pub=p_pub,
 code=gen_random_uuid(),expires=clock_timestamp()+interval '10 seconds' where card=m.card returning code into r;
 return r;
end $$;

-- Single use identification only. No authorization to unlock doors.
create function public.mobile_consume(payload text) returns uuid
language sql security definer set search_path='' as $$
 update prime_pass.mobile_cards m set code=null,expires=null
 where payload='PP2:'||m.code::text and m.expires>clock_timestamp()
 and exists(select from prime_pass.wallet_cards where token=m.card)
 returning m.card
$$;
revoke all on function public.mobile_invite(uuid,uuid),public.mobile_issue(uuid,text,text,uuid,bigint),public.mobile_consume(text) from public,anon,authenticated;
grant execute on function public.mobile_invite(uuid,uuid),public.mobile_issue(uuid,text,text,uuid,bigint),public.mobile_consume(text) to service_role;
