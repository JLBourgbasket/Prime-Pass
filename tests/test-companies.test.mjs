import { before, after, test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import { salesSummary } from '../src/lib/model.ts'
import { createTestHandler } from '../supabase/functions/_shared/test-handler.ts'
const db = new PGlite(), admin = randomUUID(), user = randomUUID()
let real, demo, today
const rpc = async (name, actor, action, data={}) => (await db.query(`select public.${name}($1,$2,$3) r`,[actor,action,JSON.stringify(data)])).rows[0].r
const main = async (action,data={},actor=admin) => action==='snapshot' && actor===admin ? (await db.query('select public.prime_pass_test_snapshot($1) r',[actor])).rows[0].r : rpc('prime_pass_execute',actor,action,data)
const tests = (action,data={},actor=admin) => rpc('prime_pass_tests',actor,action,data)
before(async()=>{
 await db.exec('create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key)')
 for(const f of ['prime_pass_v2.sql','vip_sales.sql','subscriptions.sql','admin_discounts.sql','subscription_notifications.sql','subscriber_receipts.sql']) await db.exec(await readFile(new URL('../supabase/'+f,import.meta.url),'utf8'))
 await db.exec('create table public.prime_pass_updates(company_id uuid primary key references prime_pass.companies(id),revision bigint default 1);grant all on public.prime_pass_updates to service_role')
 for(const f of ['client_lifecycle.sql','plus_business_billing.sql','plus_business_duo.sql','pass_billing_logo.sql','test_companies.sql','test_snapshot_isolation.sql']) await db.exec(await readFile(new URL('../supabase/'+f,import.meta.url),'utf8'))
 await db.query('insert into auth.users values($1),($2)',[admin,user]);await db.query("insert into prime_pass.accounts(user_id,role) values($1,'prime_admin')",[admin]);await db.exec('set role service_role')
 today=(await db.query("select (now() at time zone 'Europe/Paris')::date::text d")).rows[0].d
 real=(await main('create_company',{name:'Real',contact_name:'Contact',email:'real@example.com',phone:'0102030405',auth_user_id:user,request_id:randomUUID(),starts_on:today,ends_on:'2030-12-31',daily_rights:1,paid_amount:2690})).id
})
after(()=>db.close())
test('test creation is idempotent and needs neither subscription nor Auth account',async()=>{
 const input={request_id:randomUUID(),name:'Prospect Exemple',contact_name:'Contact Démonstration',daily_rights:2,test_appointment:'8 janvier 2027 · 11h'}
 const created=await tests('create',input);demo=created.company.id
 assert.equal((await tests('create',input)).company.id,demo)
 const s=await main('snapshot'),c=s.companies.find(c=>c.id===demo),ct=s.contracts.find(c=>c.company_id===demo)
 assert.equal(c.is_test,true);assert.equal(c.test_appointment,input.test_appointment);assert.match(c.email,/@demo.invalid$/)
 assert.equal(ct.daily_rights,2);assert.equal(Number(ct.paid_amount),0);assert.equal(Number(ct.amount_due),0)
 assert.equal(s.beneficiaries.filter(p=>p.company_id===demo).length,3)
 assert.equal((await db.query('select count(*) n from prime_pass.accounts where company_id=$1',[demo])).rows[0].n,0)
 assert.equal((await db.query('select count(*) n from prime_pass.subscriptions')).rows[0].n,0)
 assert.equal(salesSummary(s).enterpriseCount,1);assert.equal(salesSummary(s).enterpriseAmount,2690)
})
test('reservations, capacity, cancellations, cryo and reset work without affecting real companies',async()=>{
 const people=(await main('snapshot')).beneficiaries.filter(p=>p.company_id===demo)
 for(const p of people.slice(0,2))await main('claim',{company_id:demo,beneficiary_id:p.id,access_date:today,request_id:randomUUID()})
 await assert.rejects(()=>main('claim',{company_id:demo,beneficiary_id:people[2].id,access_date:today,request_id:randomUUID()}),/Tous les droits/)
 const cl=(await main('snapshot')).claims.find(c=>c.company_id===demo)
 await main('cancel_claim',{company_id:demo,id:cl.id})
 await main('claim',{company_id:demo,beneficiary_id:people[2].id,access_date:today,request_id:randomUUID()})
 await main('record_cryo',{company_id:demo,beneficiary_id:people[0].id,performed_on:today,request_id:randomUUID()})
 const before=(await main('snapshot')).contracts.find(c=>c.company_id===real)
 await tests('reset',{company_id:demo});const s=await main('snapshot')
 assert.equal(s.claims.filter(c=>c.company_id===demo).length,0);assert.equal(s.cryo.filter(c=>c.company_id===demo).length,0)
 assert.equal(s.beneficiaries.filter(c=>c.company_id===demo).length,3);assert.deepEqual(s.contracts.find(c=>c.company_id===real),before)
 assert.ok(s.audit.some(a=>a.action==='test_reset'&&a.company_id===demo))
 await assert.rejects(()=>tests('reset',{company_id:real}),/entreprise test/)
})
test('only active Prime administrators can create or reset tests; company snapshots stay isolated',async()=>{
 await assert.rejects(()=>tests('create',{request_id:randomUUID(),name:'Forbidden'},user),/réservée/)
 await assert.rejects(()=>tests('reset',{company_id:demo},user),/réservée/)
 await assert.rejects(()=>tests('create',{request_id:randomUUID(),name:'Forbidden'},randomUUID()),/réservée/)
 assert.equal((await main('snapshot',{},user)).companies.some(c=>c.is_test),false)
 await db.exec('reset role;set role authenticated');await assert.rejects(()=>tests('create',{}),/permission denied/);await db.exec('reset role;set role service_role')
})
test('invalid test contracts roll back the whole creation',async()=>{
 await assert.rejects(()=>tests('create',{request_id:randomUUID(),name:'Invalid',daily_rights:0}),/check constraint/)
 assert.equal((await main('snapshot')).companies.some(c=>c.name==='Invalid'),false)
})
test('test API never provisions a login or sends an email; access links are blocked',async()=>{
 const calls=[]
 const factory=()=>({auth:{getUser:async()=>({data:{user:{id:admin}}}),getClaims:async()=>({data:{claims:{sub:admin,aal:'aal2'}}})},rpc:async(name,args)=>{
  if(name==='prime_pass_security_role')return {data:'prime_admin'}
  calls.push([name,args]);return {data:args.p_action==='snapshot'?{account:{role:'prime_admin'},companies:[{id:demo,is_test:true,email:'blocked@example.com'}]}:{ok:true}}
 }})
 const handle=createTestHandler(factory,k=>({SUPABASE_URL:'https://test.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'}[k]))
 const req=(action,data={})=>new Request('https://test.supabase.co/functions/v1/prime-pass',{method:'POST',headers:{Origin:'https://primepassentreprise.netlify.app',Authorization:'Bearer valid'},body:JSON.stringify({action,data})})
 assert.equal((await handle(req('test_create',{name:'Test'}))).status,200)
 assert.equal(calls[0][0],'prime_pass_tests');assert.equal(calls[0][1].p_actor,admin)
 assert.equal((await handle(req('test_reset',{company_id:demo}))).status,200)
 const response=await handle(req('send_access_link',{company_id:demo}));assert.equal(response.status,400);assert.match((await response.json()).error,/Requête invalide/)
})

test('dedicated test API rejects missing or forged sessions, foreign origins, and oversized input',async()=>{
 const calls=[]
 const factory=()=>({auth:{getUser:async token=>({data:{user:token==='valid'?{id:admin}:null}})},rpc:async(...a)=>{calls.push(a);return {data:{ok:true}}}})
 const handle=createTestHandler(factory,k=>({SUPABASE_URL:'https://test.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'server-only'}[k]))
 const req=(token='valid',origin='https://primepassentreprise.netlify.app',body='{}')=>new Request('https://test.supabase.co',{method:'POST',headers:{Authorization:token?'Bearer '+token:'',Origin:origin},body})
 assert.equal((await handle(req(''))).status,401);assert.equal((await handle(req('forged'))).status,401)
 assert.equal((await handle(req('valid','https://foreign.example'))).status,403)
 assert.equal((await handle(req('valid',undefined,'x'.repeat(10001)))).status,413)
 assert.equal(calls.length,0)
})

test('standard snapshots omit tests even for administrators; dedicated snapshots require an admin',async()=>{
 const live=await rpc('prime_pass_execute',admin,'snapshot')
 assert.equal(live.companies.some(c=>c.is_test),false)
 for(const field of ['contracts','beneficiaries','claims','cryo','audit'])assert.equal(live[field].some(c=>c.company_id===demo),false)
 assert.ok((await main('snapshot')).companies.some(c=>c.id===demo))
 await assert.rejects(()=>db.query('select public.prime_pass_test_snapshot($1)',[user]),/réservée/)
 await db.exec('reset role;set role authenticated');await assert.rejects(()=>db.query('select public.prime_pass_test_snapshot($1)',[admin]),/permission denied/);await db.exec('reset role;set role service_role')
})
