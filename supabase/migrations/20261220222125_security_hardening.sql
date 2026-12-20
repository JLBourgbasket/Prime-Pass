-- Server-only application data and explicit authorization boundaries.
alter table prime_pass.wallet_log enable row level security;
alter table prime_pass.qr_jobs enable row level security;
alter table prime_pass.mobile_cards enable row level security;
alter table prime_pass.mobile_requests enable row level security;
revoke all on prime_pass.wallet_log,prime_pass.qr_jobs,prime_pass.mobile_cards,prime_pass.mobile_requests from public,anon,authenticated;
grant all on prime_pass.wallet_log,prime_pass.qr_jobs,prime_pass.mobile_cards,prime_pass.mobile_requests to service_role;
grant select on prime_pass.wallet_cards to service_role;
revoke all on function prime_pass.duo_identity(),prime_pass.redact_identity(),prime_pass.rotate_card() from public,anon,authenticated;
grant execute on function prime_pass.duo_identity(),prime_pass.redact_identity(),prime_pass.rotate_card() to service_role;
alter default privileges in schema prime_pass revoke execute on functions from public;

create function public.prime_pass_security_role(p_actor uuid) returns text
language sql stable security invoker set search_path='' as $$
 select a.role from prime_pass.accounts a where a.user_id=p_actor and a.active
 and (a.role='prime_admin' or exists(select from prime_pass.companies c where c.id=a.company_id and c.active));
$$;
revoke all on function public.prime_pass_security_role(uuid) from public,anon,authenticated;
grant execute on function public.prime_pass_security_role(uuid) to service_role;

-- Browser RPC removed: all card management now passes through the same
-- authenticated Edge handler and mandatory administrator MFA check.
revoke all on function public.wallet_manage(uuid,text) from public,anon,authenticated;
create function public.prime_pass_wallet_manage(p_actor uuid,card uuid,operation text) returns text
language plpgsql security invoker set search_path='' as $$
declare c prime_pass.wallet_cards; l prime_pass.wallet_log;
begin
 if operation is null or operation not in ('status','resend','rotate') then raise exception 'Opération de carte invalide'; end if;
 select w.* into c from prime_pass.wallet_cards w join prime_pass.accounts a
 on a.active and a.user_id=p_actor and (a.role='prime_admin' or w.company_id=a.company_id)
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

revoke all on function public.prime_pass_wallet_manage(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.prime_pass_wallet_manage(uuid,uuid,text) to service_role;

-- Realtime contains only revisions, but administrator subscriptions also require MFA.
create or replace function prime_pass.can_see_company(p_company uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select exists(select 1 from prime_pass.accounts a where a.user_id=auth.uid() and a.active and
 ((a.role='prime_admin' and auth.jwt()->>'aal'='aal2') or
 (a.role='company' and a.company_id=p_company and exists(select 1 from prime_pass.companies c where c.id=p_company and c.active))));
$$;
revoke all on function prime_pass.can_see_company(uuid) from public,anon;
grant execute on function prime_pass.can_see_company(uuid) to authenticated;

-- Cover foreign keys used by administrative history and lifecycle operations.
create index if not exists accounts_company_id on prime_pass.accounts(company_id);
create index if not exists audit_actor_id on prime_pass.audit(actor_id);
create index if not exists audit_company_id on prime_pass.audit(company_id);
create index if not exists beneficiaries_company_id on prime_pass.beneficiaries(company_id);
create index if not exists claims_actor_id on prime_pass.claims(actor_id);
create index if not exists claims_company_id on prime_pass.claims(company_id);
create index if not exists cryo_actor_id on prime_pass.cryo(actor_id);
create index if not exists cryo_beneficiary_id on prime_pass.cryo(beneficiary_id);
create index if not exists cryo_company_id on prime_pass.cryo(company_id);
create index if not exists mobile_requests_created on prime_pass.mobile_requests(created);
