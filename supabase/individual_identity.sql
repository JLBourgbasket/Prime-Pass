-- Apply once after test_snapshot_isolation.sql, before the web release.
-- Nullable dates keep legacy subscriptions and clients compatible.
alter table prime_pass.beneficiaries add column member_email text, add column birth_date date,
 add column qr_token uuid not null default gen_random_uuid() unique;
alter table prime_pass.vips add column member_email text, add column birth_date date,
 add column qr_token uuid not null default gen_random_uuid() unique,
 add column duo_member_email text, add column duo_birth_date date, add column duo_qr_token uuid unique;
update prime_pass.vips set duo_qr_token=gen_random_uuid() where duo;

create function prime_pass.check_birth(raw text) returns date
language plpgsql set search_path='' as $$
begin
 if raw is null or raw='' then return null; end if;
 if raw !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' or raw::date not between date '1900-01-01' and (now() at time zone 'Europe/Paris')::date then
   raise exception 'Date de naissance invalide';
 end if;
 return raw::date;
exception when datetime_field_overflow or invalid_datetime_format then
 raise exception 'Date de naissance invalide';
end $$;
revoke all on function prime_pass.check_birth(text) from public;
grant execute on function prime_pass.check_birth(text) to service_role;

create function prime_pass.duo_identity() returns trigger language plpgsql set search_path='' as $$
begin
 if not new.duo then
   new.duo_birth_date:=null;
   new.duo_member_email:=null;
   new.duo_qr_token:=null;
 elsif tg_op='INSERT' then
   new.duo_qr_token:=gen_random_uuid();
 elsif old.duo_qr_token is null or (old.duo_first_name,old.duo_last_name) is distinct from (new.duo_first_name,new.duo_last_name) then
   new.duo_qr_token:=gen_random_uuid();
   if new.duo_member_email is not distinct from old.duo_member_email then new.duo_member_email:=null; end if;
   if new.duo_birth_date is not distinct from old.duo_birth_date then new.duo_birth_date:=null; end if;
 else
   new.duo_qr_token:=old.duo_qr_token;
 end if;
 return new;
end $$;
create trigger maintain_duo_identity before insert or update on prime_pass.vips
 for each row execute function prime_pass.duo_identity();

-- Preserve installed billing, logo and test isolation extensions. Fail on schema drift.
do $$
declare src text; part text[];
begin
 src:=pg_get_functiondef('public.prime_pass_execute_including_tests(uuid,text,jsonb)'::regprocedure);
 foreach part slice 1 in array array[
  ['beneficiaries(company_id,first_name,last_name) values(cid,',
   'beneficiaries(company_id,member_email,birth_date,first_name,last_name) values(cid,lower(nullif(trim(p_data->>''member_email''),'''')),prime_pass.check_birth(p_data->>''birth_date''),'],
  ['update prime_pass.beneficiaries set first_name=',
   'update prime_pass.beneficiaries set member_email=lower(nullif(trim(coalesce(p_data->>''member_email'',member_email)),'''')),birth_date=coalesce(prime_pass.check_birth(p_data->>''birth_date''),birth_date),first_name='],
  ['insert into prime_pass.vips(id,first_name,','insert into prime_pass.vips(id,member_email,duo_member_email,birth_date,duo_birth_date,first_name,'],
  ['values(target,trim(p_data->>''first_name''),',
   'values(target,lower(nullif(trim(coalesce(p_data->>''member_email'',old_data->>''member_email'')),'''')),lower(nullif(trim(coalesce(p_data->>''duo_member_email'',old_data->>''duo_member_email'')),'''')),prime_pass.check_birth(p_data->>''birth_date''),prime_pass.check_birth(p_data->>''duo_birth_date''),trim(p_data->>''first_name''),'],
  ['on conflict(id) do update set first_name=excluded.first_name,',
   'on conflict(id) do update set member_email=excluded.member_email,duo_member_email=excluded.duo_member_email,birth_date=coalesce(excluded.birth_date,vips.birth_date),duo_birth_date=coalesce(excluded.duo_birth_date,vips.duo_birth_date),first_name=excluded.first_name,']
 ] loop
  if array_length(string_to_array(src,part[1]),1) is distinct from 2 then raise exception 'Unexpected RPC definition %',part[1]; end if;
  src:=replace(src,part[1],part[2]);
 end loop;
 execute src;
 src:=pg_get_functiondef('public.prime_pass_subscriptions(uuid,text,jsonb)'::regprocedure);
 part:=array['for item in select value from jsonb_array_elements(p_data->''participants'') loop'];
 if position(part[1] in src)=0 then raise exception 'Unexpected subscription RPC'; end if;
 execute replace(src,part[1],part[1]||' perform prime_pass.check_birth(item->>''birth_date''); perform prime_pass.check_birth(item->>''duo_birth_date'');');
end $$;

-- Do not duplicate identities in the administrative event log.
create function prime_pass.redact_identity() returns trigger language plpgsql set search_path='' as $$
declare field text; keys text[]:=array['member_email','duo_member_email','birth_date','duo_birth_date','qr_token','duo_qr_token'];
begin
 if jsonb_typeof(new.detail)='object' then
  new.detail:=new.detail-keys;
  foreach field in array array['input','before','after'] loop
   if jsonb_typeof(new.detail->field)='object' then
    new.detail:=jsonb_set(new.detail,array[field],(new.detail->field)-keys);
   end if;
  end loop;
 end if;
 return new;
end $$;
create trigger redact_identity before insert on prime_pass.audit
 for each row execute function prime_pass.redact_identity();

alter table prime_pass.vips add constraint distinct_personal_mail
 check (member_email is null or duo_member_email is null or member_email<>duo_member_email);

-- Each active named participant owns a separate credential, never the payer.
create function prime_pass.rotate_card() returns trigger language plpgsql set search_path='' as $$
begin
 if new.member_email is distinct from old.member_email or (old.active and not new.active)
   or (old.first_name,old.last_name) is distinct from (new.first_name,new.last_name)
   or current_setting('prime.rotate',true)=old.qr_token::text then
  new.qr_token:=gen_random_uuid();
 end if;
 if tg_table_name='vips' then
  if new.duo and (new.duo_member_email is distinct from old.duo_member_email
   or (old.active and not new.active) or current_setting('prime.rotate',true)=old.duo_qr_token::text) then
    new.duo_qr_token:=gen_random_uuid();
  end if;
 end if;
 return new;
end $$;
create trigger rotate_card before update on prime_pass.vips for each row execute function prime_pass.rotate_card();
create trigger rotate_card before update on prime_pass.beneficiaries for each row execute function prime_pass.rotate_card();

create view prime_pass.wallet_cards as
 select b.qr_token token,b.company_id,b.member_email email,b.first_name||' '||b.last_name holder,'Prime PASS' offer
 from prime_pass.beneficiaries b join prime_pass.companies c on c.id=b.company_id
 where b.active and c.active and not c.is_test and exists(
 select 1 from prime_pass.contracts t where t.company_id=c.id and t.retired_at is null
 and t.ends_on >= (now() at time zone 'Europe/Paris')::date)
 union all
 select x.token,null::uuid,x.email,x.holder,'Prime PLUS'
 from prime_pass.vips v cross join lateral (values
 (v.qr_token,v.member_email,v.first_name||' '||v.last_name),
 (v.duo_qr_token,v.duo_member_email,v.duo_first_name||' '||v.duo_last_name)
 ) x(token,email,holder)
 where v.active and x.token is not null and v.ends_on >= (now() at time zone 'Europe/Paris')::date;
create table prime_pass.wallet_log(
 token uuid primary key, attempts int not null default 0, retry_at timestamptz not null default now(),
 sent_at timestamptz, lease uuid, requested_at timestamptz);
revoke all on prime_pass.wallet_log,prime_pass.wallet_cards from public,anon,authenticated;

create function public.wallet_manage(card uuid,operation text) returns text
language plpgsql security definer set search_path='' as $$
declare c prime_pass.wallet_cards; l prime_pass.wallet_log;
begin
 select w.* into c from prime_pass.wallet_cards w join prime_pass.accounts a
 on a.active and a.user_id=auth.uid() and (a.role='prime_admin' or w.company_id=a.company_id)
 where w.token=card;
 if not found then raise exception 'Carte indisponible'; end if;
 if operation='rotate' then
  perform set_config('prime.rotate',card::text,true);
  if c.company_id is null then
   update prime_pass.vips set active=active where qr_token=card or duo_qr_token=card;
  else
   update prime_pass.beneficiaries set active=active where qr_token=card;
  end if;
  perform set_config('prime.rotate','',true);
  return 'Carte remplacée. Actualisez la page.';
 end if;
 if c.email is null then return 'Adresse personnelle à compléter'; end if;
 if operation='resend' then
  insert into prime_pass.wallet_log(token,requested_at) values(card,now())
  on conflict(token) do update set attempts=0,sent_at=null,retry_at=now(),requested_at=now()
  where (wallet_log.requested_at is null or wallet_log.requested_at<now()-interval '5 minutes')
    and (wallet_log.lease is null or wallet_log.retry_at<now())
    and (wallet_log.sent_at is null or wallet_log.sent_at<now()-interval '5 minutes');
  if not found then return 'Envoi en cours ou récent. Réessayez dans 5 minutes.'; end if;
 end if;
 select * into l from prime_pass.wallet_log where token=card;
 return case when l.sent_at is not null then 'Envoi accepté par le serveur mail'
 when l.attempts>=4 and l.lease is null then 'Échec à vérifier' else 'En attente d’envoi' end;
end $$;
revoke all on function public.wallet_manage(uuid,text) from public,anon;
grant execute on function public.wallet_manage(uuid,text) to authenticated;

create function public.wallet_next() returns jsonb language plpgsql security definer set search_path='' as $$
declare c prime_pass.wallet_cards; ticket uuid;
begin
 perform pg_advisory_xact_lock(735901);
 select w.* into c from prime_pass.wallet_cards w left join prime_pass.wallet_log l using(token)
 where w.email ~ '^[^[:space:],;<>@]+@[^[:space:],;<>@]+[.][^[:space:],;<>@]+$'
 and l.sent_at is null and coalesce(l.attempts,0)<4 and coalesce(l.retry_at,now())<=now()
 order by w.token limit 1;
 if not found then return null; end if;
 ticket:=gen_random_uuid();
 insert into prime_pass.wallet_log(token,attempts,retry_at,lease) values(c.token,1,now()+interval '10 minutes',ticket)
 on conflict(token) do update set attempts=wallet_log.attempts+1,retry_at=excluded.retry_at,lease=ticket;
 return to_jsonb(c)||jsonb_build_object('ticket',ticket);
end $$;
create function public.wallet_finish(card uuid,ticket uuid,ok boolean) returns void
language sql security definer set search_path='' as $$
 update prime_pass.wallet_log set sent_at=case when ok then now() end,lease=null where token=card and lease=ticket
$$;
revoke all on function public.wallet_next(),public.wallet_finish(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.wallet_next(),public.wallet_finish(uuid,uuid,boolean) to service_role;
