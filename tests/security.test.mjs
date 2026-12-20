import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'
import {createHandler} from '../supabase/functions/_shared/handler.ts'
import {createTestHandler} from '../supabase/functions/_shared/test-handler.ts'
const env=k=>({SUPABASE_URL:'https://test.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'}[k])
const request=(action,data={})=>new Request('https://test.supabase.co',{method:'POST',headers:{Authorization:'Bearer verified',Origin:'https://primepassentreprise.netlify.app'},body:JSON.stringify({action,data})})
for(const create of [createHandler,createTestHandler]) {
 test(create.name+': admin MFA is required before data access or mutations',async()=>{
  const calls=[]
  const factory=(aal='aal1',role='prime_admin',claimsError=false)=>()=>({
   auth:{getUser:async()=>({data:{user:{id:'verified-user',user_metadata:{aal:'aal2'}}}}),getClaims:async()=>claimsError?{error:{message:'invalid'}}:{data:{claims:{sub:'verified-user',aal}}}},
   rpc:async(name,args)=>{calls.push([name,args]);return name==='prime_pass_security_role'?{data:role}:{data:args.p_action==='snapshot'?{account:{role:'prime_admin'},companies:[]}:{ok:true}}}
  })
  const action=create===createHandler?'snapshot':'test_snapshot'
  const r=await create(factory(),env)(request(action,{aal:'aal2',role:'prime_admin'}))
  assert.equal(r.status,403);assert.equal((await r.json()).code,'MFA_REQUIRED')
  assert.deepEqual(calls.map(x=>x[0]),['prime_pass_security_role']);calls.length=0
  assert.equal((await create(factory('aal2'),env)(request(action))).status,200)
  assert.equal((await create(factory('aal2',null),env)(request(action))).status,403)
  assert.notEqual((await create(factory('aal2','prime_admin',true),env)(request(action))).status,200)
 })
}
test('company sessions retain access without admin MFA and card actor comes from session',async()=>{
 let actual
 const factory=()=>({auth:{getUser:async()=>({data:{user:{id:'verified-user'}}})},rpc:async(name,args)=>{
  if(name==='prime_pass_security_role')return {data:'company'}
  actual=[name,args];return {data:'En attente d’envoi'}
 }})
 const r=await createHandler(factory,env)(request('wallet_manage',{p_actor:'forged',card:'card',operation:'status'}))
 assert.equal(r.status,200);assert.equal((await r.json()).status,'En attente d’envoi')
 assert.equal(actual[0],'prime_pass_wallet_manage');assert.equal(actual[1].p_actor,'verified-user')
})
test('database hardening denies direct clients and preserves authorized server workflows',async()=>{
 const db=new PGlite(),admin=randomUUID(),user=randomUUID(),outsider=randomUUID(),company=randomUUID()
 try{
  await db.exec(`create role anon;create role authenticated;create role service_role bypassrls;
   create schema auth;create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz);
   create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('app.uid',true),'')::uuid$$;
   create function auth.jwt() returns jsonb language sql stable as $$select jsonb_build_object('aal',current_setting('app.aal',true))$$;
   grant usage on schema auth to authenticated;grant execute on function auth.uid(),auth.jwt() to authenticated;create publication supabase_realtime;`)
  for(const name of ['prime_pass_v2','realtime','vip_sales','subscriptions','admin_discounts','subscription_notifications','subscriber_receipts','client_lifecycle','plus_business_billing','plus_business_duo','pass_billing_logo','test_companies','test_snapshot_isolation','individual_identity','mobile_qr'])
   await db.exec(await readFile(new URL('../supabase/'+name+'.sql',import.meta.url),'utf8'))
  await db.exec('create table prime_pass.qr_jobs(id uuid primary key,created_at timestamptz,request_id bigint)')
  await db.exec(await readFile(new URL('../supabase/security_hardening.sql',import.meta.url),'utf8'))
  await db.query('insert into auth.users(id) values($1),($2),($3)',[admin,user,outsider])
  await db.query("insert into prime_pass.companies(id,name,contact_name,email,phone,request_id) values($1,'Fixture','Contact','fixture@example.com','0102',$1)",[company])
  await db.query("insert into prime_pass.accounts(user_id,role,company_id) values($1,'prime_admin',null),($2,'company',$3)",[admin,user,company])
  await db.query("insert into prime_pass.contracts(company_id,starts_on,ends_on,daily_rights) values($1,(now() at time zone 'Europe/Paris')::date,'2030-12-31',1)",[company])
  const person=(await db.query("insert into prime_pass.beneficiaries(company_id,first_name,last_name,member_email) values($1,'Alice','Test','alice@example.com') returning qr_token",[company])).rows[0].qr_token
  const rls=(await db.query("select relname,relrowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='prime_pass' and c.relkind='r'")).rows
  assert.ok(rls.every(t=>t.relrowsecurity))
  for(const role of ['anon','authenticated']){
   await db.exec('set role '+role)
   for(const table of ['wallet_log','qr_jobs','mobile_cards','mobile_requests'])await assert.rejects(db.query('select * from prime_pass.'+table),/permission denied/)
   await assert.rejects(db.query("select public.wallet_manage($1,'status')",[person]),/permission denied/)
   await assert.rejects(db.query("select public.prime_pass_wallet_manage($1,$2,'status')",[user,person]),/permission denied/)
   await assert.rejects(db.query('select public.prime_pass_security_role($1)',[admin]),/permission denied/)
   await db.exec('reset role')
  }
  await db.exec('set role service_role')
  assert.equal((await db.query('select public.prime_pass_security_role($1) r',[admin])).rows[0].r,'prime_admin')
  assert.equal((await db.query('select public.prime_pass_security_role($1) r',[outsider])).rows[0].r,null)
  await assert.rejects(db.query("select public.prime_pass_wallet_manage($1,$2,'status')",[outsider,person]),/indisponible/)
  await assert.rejects(db.query("select public.prime_pass_wallet_manage($1,$2,'unknown')",[user,person]),/invalide/)
  await db.query("select public.prime_pass_wallet_manage($1,$2,'status')",[user,person])
  await db.query("select public.prime_pass_wallet_manage($1,$2,'rotate')",[admin,person])
  await db.exec('reset role')
  await db.query("select set_config('app.uid',$1,false)",[admin]);await db.exec("set app.aal='aal1';set role authenticated")
  assert.equal((await db.query('select * from public.prime_pass_updates')).rows.length,0)
  await db.exec("set app.aal='aal2'");assert.equal((await db.query('select * from public.prime_pass_updates')).rows.length,1)
  await db.exec("reset role;set app.aal='aal1'");await db.query("select set_config('app.uid',$1,false)",[user]);await db.exec('set role authenticated')
  assert.equal((await db.query('select * from public.prime_pass_updates')).rows.length,1)
 }finally{await db.close()}
})
