import {before,after,test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'
import {salesSummary} from '../src/lib/model.ts'
import {createNotifier} from '../supabase/functions/_shared/notifications.ts'
const db=new PGlite(),admin=randomUUID(),other=randomUUID()
const rpc=async(name,actor,action,data={})=>(await db.query(`select public.${name}($1,$2,$3) r`,[actor,action,JSON.stringify(data)])).rows[0].r
const sub=(action,data,actor=null)=>rpc('prime_pass_subscriptions',actor,action,data)
const plain={first_name:'Alice',last_name:'Test',duo:false}
const duo={...plain,duo:true,duo_first_name:'Bob',duo_last_name:'Test',duo_billing_name:'Alice Test',duo_billing_email:'alice@example.com',duo_billing_address:'Adresse personnelle test'}
const proposal=(patch={})=>({id:randomUUID(),offer:'individual',billing_mode:'business',company_name:'Entreprise test',billing_address:'Adresse entreprise test',billing_siret:'',contact_name:'Contact',email:`${randomUUID()}@example.com`,phone:'0102030405',quantity:1,participants:[duo],consent:true,website:'',ip_hash:randomUUID(),...patch})
const activate=(id,patch={})=>sub('activate',{id,starts_on:'2026-01-01',ends_on:'2026-12-31',paid_amount:1890,duo_paid_amount:800,...patch},admin)
const snapshot=()=>rpc('prime_pass_execute',admin,'snapshot')
before(async()=>{
 await db.exec('create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key)')
 for(const f of ['prime_pass_v2.sql','vip_sales.sql','subscriptions.sql','admin_discounts.sql','subscription_notifications.sql','subscriber_receipts.sql'])await db.exec(await readFile(new URL('../supabase/'+f,import.meta.url),'utf8'))
 await db.exec('create table public.prime_pass_updates(company_id uuid primary key references prime_pass.companies(id),revision bigint default 1);grant all on public.prime_pass_updates to service_role')
 for(const f of ['client_lifecycle.sql','plus_business_billing.sql','plus_business_duo.sql'])await db.exec(await readFile(new URL('../supabase/'+f,import.meta.url),'utf8'))
 await db.exec(await readFile(new URL('../supabase/migrations/20261206230203_pass_billing_logo.sql',import.meta.url),'utf8'))
 await db.query('insert into auth.users values($1),($2)',[admin,other]);await db.query("insert into prime_pass.accounts(user_id,role) values($1,'prime_admin')",[admin]);await db.exec('set role service_role')
})
after(()=>db.close())
test('professional duo stores two billing lines and rejects forged personal amounts',async()=>{
 const p=proposal({personal_duo_amount:1,total_amount:1,tax_basis:'TTC'}),r=await sub('submit',p)
 assert.equal(r.total_amount,1890);assert.equal(r.tax_basis,'HT');assert.equal(r.personal_duo_amount,800)
 const saved=await sub('get',{id:p.id},admin);assert.equal(saved.participants[0].duo_billing_email,duo.duo_billing_email)
 assert.deepEqual(await sub('submit',{...p,participants:[plain]}),r)
 await assert.rejects(()=>sub('get',{id:p.id},other),/réservée/)
 for(const patch of [{duo_billing_name:''},{duo_billing_email:'invalid'},{duo_billing_address:''},{duo_first_name:''}])await assert.rejects(()=>sub('submit',proposal({participants:[{...duo,...patch}]})),/Renseignez|Identité/)
 const personal=await sub('submit',proposal({billing_mode:'personal',company_name:'',billing_address:''}));assert.equal(personal.total_amount,2690);assert.equal(personal.personal_duo_amount,0);assert.equal(personal.tax_basis,'TTC')
})
test('one activation links two people on one record with independent paid amounts',async()=>{
 const p=proposal();await sub('submit',p)
 await assert.rejects(()=>activate(p.id,{duo_paid_amount:undefined}),/Renseignez le règlement/)
 const r=await activate(p.id);assert.equal(r.linked_records.length,1);const id=r.linked_records[0].vip_id
 assert.deepEqual(await activate(p.id),r)
 const v=(await snapshot()).vips.find(v=>v.id===id)
 const listed=(await sub('list',{},admin)).subscriptions.find(item=>item.id===p.id)
 assert.equal(listed.status,'activated')
 assert.equal(listed.billing_address,p.billing_address)
 assert.equal(listed.participants[0].duo_billing_address,duo.duo_billing_address)
 assert.equal(v.company_name,p.company_name)
 assert.equal(v.billing_address,p.billing_address)
 assert.equal(v.duo_billing_address,duo.duo_billing_address)
 assert.equal(v.billing_mode,'business');assert.equal(v.duo,true);assert.equal(Number(v.list_amount),1890);assert.equal(Number(v.paid_amount),1890);assert.equal(Number(v.duo_list_amount),800);assert.equal(Number(v.duo_paid_amount),800)
 const t=salesSummary({today:'2026-02-01',contracts:[],companies:[],vips:[v]});assert.equal(t.total,2);assert.equal(t.duoCount,1);assert.equal(t.businessAmount,1890);assert.equal(t.personalDuoAmount,800);assert.equal(t.individualAmount,0)
 assert.equal((await snapshot()).companies.length,0)
})
test('multiple named memberships distribute professional and personal payments without rounding loss',async()=>{
 const p=proposal({quantity:3,participants:[duo,plain,{...duo,first_name:'Carol'}]});const quote=await sub('submit',p);assert.equal(quote.total_amount,5670);assert.equal(quote.personal_duo_amount,1600)
 const r=await activate(p.id,{paid_amount:5000.01,duo_paid_amount:1500.01})
 const ids=new Set(r.linked_records.map(x=>x.vip_id)),vips=(await snapshot()).vips.filter(v=>ids.has(v.id))
 assert.equal(vips.length,3);assert.equal(vips.reduce((n,v)=>n+Math.round(Number(v.paid_amount)*100),0),500001);assert.equal(vips.reduce((n,v)=>n+Math.round(Number(v.duo_paid_amount)*100),0),150001)
 assert.equal(Number(vips.find(v=>!v.duo).duo_paid_amount),0)
})
test('editing, reductions, archive and renewal keep both identities and payment bases',async()=>{
 const p=proposal();await sub('submit',p);const r=await activate(p.id,{discount:'jl_group',paid_amount:1512,duo_paid_amount:640});const id=r.linked_records[0].vip_id
 let v=(await snapshot()).vips.find(v=>v.id===id);assert.equal(Number(v.amount_due),1512);assert.equal(Number(v.duo_amount_due),640)
 await rpc('prime_pass_execute',admin,'save_vip',{...v,first_name:'Edited'})
 v=(await snapshot()).vips.find(v=>v.id===id);assert.equal(Number(v.duo_paid_amount),640);assert.equal(v.duo_billing_email,duo.duo_billing_email)
 await assert.rejects(()=>rpc('prime_pass_execute',other,'save_vip',{...v}),/non autorisé/)
 await assert.rejects(()=>rpc('prime_pass_execute',admin,'save_vip',{...v,discount:'free',paid_amount:0}),/vips_duo_free_paid/)
 await rpc('prime_pass_lifecycle',admin,'archive_vip',{id})
 await rpc('prime_pass_lifecycle',admin,'restore_vip',{id,profile:'individual',duo:true,duo_first_name:'Bob',duo_last_name:'Test',starts_on:'2027-01-01',ends_on:'2027-12-31',paid_amount:1890,duo_paid_amount:800})
 v=(await snapshot()).vips.find(v=>v.id===id);assert.equal(v.active,true);assert.equal(Number(v.duo_paid_amount),800);assert.equal(v.duo_billing_address,duo.duo_billing_address)
 await db.exec('reset role;set role anon');await assert.rejects(()=>sub('submit',proposal()),/permission denied/);await assert.rejects(()=>db.query('select duo_billing_email from prime_pass.vips'),/permission denied/);await db.exec('reset role;set role service_role')
})
test('receipt and Prime notification explicitly separate the professional and personal lines',async()=>{
 const p=proposal({tax_basis:'HT',total_amount:1890,personal_duo_amount:800,status:'pending'}),mails=[]
 const adapter={rpc:async(name,args)=>({data:args.p_action==='claim'?{token:randomUUID(),subscription:p}:{ok:true}})}
 await createNotifier(async m=>mails.push(m),k=>({SMTP_FROM:'vip@primesportsante.fr',SUBSCRIPTION_NOTIFY_TO:'vip@primesportsante.fr'}[k]))(adapter,p.id)
 assert.equal(mails.length,2)
 for(const m of mails){assert.match(m.text,/1890\.00 € HT/);assert.match(m.text,/800\.00 € TTC/);assert.match(m.text,/3068\.00 € TTC/);assert.ok(m.text.includes(duo.duo_billing_email));assert.ok(m.text.includes(duo.duo_billing_address))}
})
