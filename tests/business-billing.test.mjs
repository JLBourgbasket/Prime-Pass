import {before,after,test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'
import {vipTax,salesSummary} from '../src/lib/model.ts'
const db=new PGlite(),admin=randomUUID(),other=randomUUID()
const rpc=async(name,actor,action,data={})=>(await db.query(`select public.${name}($1,$2,$3) r`,[actor,action,JSON.stringify(data)])).rows[0].r
const sub=(action,data,actor=null)=>rpc('prime_pass_subscriptions',actor,action,data)
const person={first_name:'Alice',last_name:'Test',duo:false,duo_first_name:'',duo_last_name:''}
const proposal=(patch={})=>({id:randomUUID(),offer:'individual',billing_mode:'business',company_name:'Entreprise test',billing_address:'14 avenue de test, 01000 Bourg',billing_siret:'12345678901234',contact_name:'Alice Test',email:`${randomUUID()}@example.com`,phone:'0102030405',quantity:1,participants:[person],consent:true,website:'',ip_hash:randomUUID(),...patch})
before(async()=>{
 await db.exec('create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key)')
 for(const f of ['prime_pass_v2.sql','vip_sales.sql','subscriptions.sql','admin_discounts.sql','subscription_notifications.sql','subscriber_receipts.sql'])await db.exec(await readFile(new URL('../supabase/'+f,import.meta.url),'utf8'))
 await db.exec('create table public.prime_pass_updates(company_id uuid primary key references prime_pass.companies(id),revision bigint default 1);grant all on public.prime_pass_updates to service_role')
 for(const f of ['client_lifecycle.sql','plus_business_billing.sql'])await db.exec(await readFile(new URL('../supabase/'+f,import.meta.url),'utf8'))
 await db.query('insert into auth.users values($1),($2)',[admin,other]);await db.query("insert into prime_pass.accounts(user_id,role) values($1,'prime_admin')",[admin]);await db.exec('set role service_role')
})
after(()=>db.close())
test('professional PLUS prices and tax are computed by server; retries preserve billing',async()=>{
 const p=proposal({quantity:2,participants:[person,person],tax_basis:'TTC',total_amount:1})
 const r=await sub('submit',p);assert.equal(r.total_amount,3780);assert.equal(r.tax_basis,'HT')
 assert.deepEqual(await sub('submit',{...p,billing_mode:'personal'}),r)
 const saved=(await sub('get',{id:p.id},admin));assert.equal(saved.billing_mode,'business');assert.equal(saved.company_name,p.company_name);assert.equal(saved.billing_address,p.billing_address);assert.equal(saved.billing_siret,p.billing_siret)
})
test('business requires invoice identity and rejects malformed billing and mixed personal duo',async()=>{
 for(const p of [{company_name:''},{billing_address:''},{billing_siret:'123'},{billing_mode:'fake'},{participants:[{...person,duo:true,duo_first_name:'Bob',duo_last_name:'Test'}]}])await assert.rejects(()=>sub('submit',proposal(p)),/Renseignez/)
 const r=await sub('submit',proposal({billing_siret:''}));assert.equal(r.total_amount,1890)
 const personal=await sub('submit',proposal({billing_mode:'personal',company_name:'',billing_address:'',participants:[{...person,duo:true,duo_first_name:'Bob',duo_last_name:'Test'}]}));assert.equal(personal.total_amount,2690);assert.equal(personal.tax_basis,'TTC')
 const collective=await sub('submit',proposal({offer:'company',billing_mode:'personal',quantity:2,participants:[]}));assert.equal(collective.total_amount,4380);assert.equal(collective.tax_basis,'HT')
})
test('activation, admin edit and renewal retain professional billing without creating a PASS account',async()=>{
 const p=proposal();await sub('submit',p)
 await assert.rejects(()=>sub('activate',{id:p.id},other),/réservée/)
 const data={id:p.id,starts_on:'2026-01-01',ends_on:'2026-12-31',paid_amount:1890}
 const r=await sub('activate',data,admin);await sub('activate',data,admin)
 const id=r.linked_records[0].vip_id
 let v=(await db.query('select * from prime_pass.vips where id=$1',[id])).rows[0]
 assert.equal(v.billing_mode,'business');assert.equal(v.profile,'individual');assert.equal(Number(v.list_amount),1890);assert.equal(vipTax(v),'HT')
 assert.equal((await db.query('select count(*)::int n from prime_pass.companies')).rows[0].n,0)
 const {billing_mode,company_name,billing_address,billing_siret,...legacy}=v
 await rpc('prime_pass_execute',admin,'save_vip',{...legacy,first_name:'Edited'})
 v=(await db.query('select * from prime_pass.vips where id=$1',[id])).rows[0];assert.equal(v.billing_mode,'business');assert.equal(v.company_name,p.company_name)
 await rpc('prime_pass_lifecycle',admin,'archive_vip',{id})
 await rpc('prime_pass_lifecycle',admin,'restore_vip',{id,profile:'individual',duo:false,starts_on:'2027-01-01',ends_on:'2027-12-31',paid_amount:1890})
 v=(await db.query('select * from prime_pass.vips where id=$1',[id])).rows[0];assert.equal(v.billing_mode,'business');assert.equal(v.company_name,p.company_name)
 v=(await rpc('prime_pass_execute',admin,'snapshot')).vips.find(x=>x.id===id)
 const s=salesSummary({today:'2027-02-01',companies:[],contracts:[],vips:[v,{...v,billing_mode:'personal',paid_amount:1800}]});assert.equal(s.businessAmount,1890);assert.equal(s.individualAmount,1800)
 await db.exec('reset role;set role anon');await assert.rejects(()=>sub('submit',proposal()),/permission denied/);await assert.rejects(()=>db.query('select billing_address from prime_pass.subscriptions'),/permission denied/)
 await db.exec('reset role;set role service_role')
})

test('professional receipt and Prime notification carry billing identity and exact tax amounts',async()=>{
 const {createNotifier}=await import('../supabase/functions/_shared/notifications.ts')
 const messages=[],p=proposal({tax_basis:'HT',total_amount:1890,status:'pending'})
 const adapter={rpc:async(name,args)=>({data:args.p_action==='claim'?{token:randomUUID(),subscription:p}:{ok:true}})}
 const notifier=createNotifier(async m=>messages.push(m),k=>({SMTP_FROM:'vip@primesportsante.fr',SUBSCRIPTION_NOTIFY_TO:'vip@primesportsante.fr'}[k]))
 await notifier(adapter,p.id)
 assert.equal(messages.length,2)
 for(const m of messages){assert.match(m.text,/Prime PLUS/);assert.match(m.text,/professionnel/);assert.match(m.text,/1890\.00 € HT/);assert.match(m.text,/2268\.00 € TTC/);assert.ok(m.text.includes(p.billing_address));assert.ok(m.text.includes(p.billing_siret))}
})
