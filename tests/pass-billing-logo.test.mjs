import {before,after,test} from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {randomUUID} from 'node:crypto'
import {PGlite} from '@electric-sql/pglite'
import {createSubscriptionHandler} from '../supabase/functions/_shared/subscription-handler.ts'
import {createNotifier} from '../supabase/functions/_shared/notifications.ts'
const db=new PGlite(),admin=randomUUID(),companyUser=randomUUID(),other=randomUUID()
const png='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII='
const proposal=(patch={})=>({id:randomUUID(),offer:'company',company_name:'Entreprise test',billing_address:'14 avenue de test\n01000 Bourg-en-Bresse',billing_siret:'12345678901234',logo:png,contact_name:'Contact',email:`${randomUUID()}@example.com`,phone:'0102030405',quantity:2,participants:[],consent:true,website:'',ip_hash:randomUUID(),...patch})
const rpc=async(name,actor,action,data={})=>(await db.query(`select public.${name}($1,$2,$3) r`,[actor,action,JSON.stringify(data)])).rows[0].r
const sub=(action,data,actor=null)=>rpc('prime_pass_subscriptions',actor,action,data)
before(async()=>{
 await db.exec('create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key)')
 for(const f of ['prime_pass_v2.sql','vip_sales.sql','subscriptions.sql','admin_discounts.sql','subscription_notifications.sql','subscriber_receipts.sql'])await db.exec(await readFile(new URL('../supabase/'+f,import.meta.url),'utf8'))
 await db.exec('create table public.prime_pass_updates(company_id uuid primary key references prime_pass.companies(id),revision bigint default 1);grant all on public.prime_pass_updates to service_role')
 for(const f of ['client_lifecycle.sql','plus_business_billing.sql','plus_business_duo.sql','pass_billing_logo.sql'])await db.exec(await readFile(new URL('../supabase/'+f,import.meta.url),'utf8'))
 await db.query('insert into auth.users values($1),($2),($3)',[admin,companyUser,other]);await db.query("insert into prime_pass.accounts(user_id,role) values($1,'prime_admin')",[admin]);await db.exec('set role service_role')
})
after(()=>db.close())
test('PASS intake stores invoice identity and optional logo without changing prices or provisioning access',async()=>{
 const p=proposal({total_amount:1}),r=await sub('submit',p);assert.equal(r.total_amount,4380);assert.equal(r.tax_basis,'HT')
 const saved=await sub('get',{id:p.id},admin);assert.equal(saved.billing_address,p.billing_address);assert.equal(saved.billing_siret,p.billing_siret);assert.equal(saved.logo,png)
 assert.deepEqual(await sub('submit',{...p,logo:null,billing_address:'Changed'}),r)
 assert.equal((await sub('get',{id:p.id},admin)).logo,png)
 assert.equal((await db.query('select count(*)::int n from prime_pass.companies')).rows[0].n,0)
 await assert.rejects(()=>sub('get',{id:p.id},other),/réservée/)
 const noLogo=proposal({logo:null});await sub('submit',noLogo);assert.equal((await sub('get',{id:noLogo.id},admin)).logo,null)
})
test('PASS requires invoice address and validates SIRET and bounded PNG/JPEG data',async()=>{
 for(const patch of [{billing_address:''},{billing_address:'x'.repeat(501)},{billing_siret:'123'},{logo:'https://example.com/logo.png'},{logo:'data:image/svg+xml;base64,PHN2Zz4='},{logo:'data:image/png;base64,SGVsbG8='},{logo:'data:image/jpeg;base64,aGVsbG8='},{logo:'data:image/png;base64,'+Buffer.alloc(250001).toString('base64')}])await assert.rejects(()=>sub('submit',proposal(patch)),/Renseignez/)
 const jpg='data:image/jpeg;base64,'+Buffer.from([255,216,255,224,0,0]).toString('base64');const p=proposal({logo:jpg});await sub('submit',p);assert.equal((await sub('get',{id:p.id},admin)).logo,jpg)
})
test('activation transfers address and logo to the shared company account and keeps exact quotas',async()=>{
 const p=proposal();await sub('submit',p)
 const data={id:p.id,auth_user_id:companyUser,starts_on:'2026-01-01',ends_on:'2026-12-31',paid_amount:4380}
 const r=await sub('activate',data,admin);assert.deepEqual(await sub('activate',data,admin),r)
 const s=await rpc('prime_pass_execute',companyUser,'snapshot'),c=s.companies[0]
 assert.equal(c.logo,png);assert.equal(c.billing_address,p.billing_address);assert.equal(c.billing_siret,p.billing_siret);assert.equal(s.contracts[0].daily_rights,2);assert.equal(s.contracts[0].cryo_quota,40)
 await rpc('prime_pass_execute',admin,'update_company',{company_id:c.id,name:c.name,contact_name:c.contact_name,phone:c.phone,logo:c.logo,active:true})
 let updated=(await rpc('prime_pass_execute',companyUser,'snapshot')).companies[0];assert.equal(updated.billing_address,p.billing_address)
 await rpc('prime_pass_execute',admin,'update_company',{company_id:c.id,name:c.name,contact_name:c.contact_name,phone:c.phone,logo:null,billing_address:'Nouvelle adresse',billing_siret:'',active:true})
 updated=(await rpc('prime_pass_execute',companyUser,'snapshot')).companies[0];assert.equal(updated.billing_address,'Nouvelle adresse');assert.equal(updated.logo,null)
 await assert.rejects(()=>rpc('prime_pass_execute',companyUser,'update_company',{company_id:c.id,billing_address:'Hijacked'}),/réservée/)
})
test('public endpoint permits a logo larger than metadata limit but still rejects oversized metadata and bodies',async()=>{
 const calls=[];const handle=createSubscriptionHandler(()=>({rpc:async(name,args)=>{calls.push(args);return {data:{ok:true}}}}),k=>({SUPABASE_URL:'https://test.supabase.co',SUPABASE_SECRET_KEYS:'{"default":"secret"}'}[k]))
 const req=data=>new Request('https://test.supabase.co',{method:'POST',headers:{Origin:'https://primepassentreprise.netlify.app','Content-Type':'application/json'},body:JSON.stringify(data)})
 const image=Buffer.alloc(90000);Buffer.from('89504e470d0a1a0a','hex').copy(image);const logo='data:image/png;base64,'+image.toString('base64')
 assert.equal((await handle(req(proposal({logo})))).status,200);assert.equal(calls.length,1);assert.equal(calls[0].p_data.logo,logo)
 assert.equal((await handle(req(proposal({logo,billing_address:'x'.repeat(33000)})))).status,413);assert.equal(calls.length,1)
 assert.equal((await handle(req({logo:'x'.repeat(400000)}))).status,413);assert.equal(calls.length,1)
})
test('receipt and Prime notification include PASS billing address without embedding the uploaded data',async()=>{
 const p=proposal({tax_basis:'HT',total_amount:4380,status:'pending'}),mails=[]
 const adapter={rpc:async(name,args)=>({data:args.p_action==='claim'?{token:randomUUID(),subscription:p}:{ok:true}})}
 await createNotifier(async m=>mails.push(m),k=>({SMTP_FROM:'vip@primesportsante.fr',SUBSCRIPTION_NOTIFY_TO:'vip@primesportsante.fr'}[k]))(adapter,p.id)
 for(const m of mails){assert.ok(m.text.includes(p.billing_address));assert.ok(m.text.includes(p.billing_siret));assert.match(m.text,/Logo de l’entreprise enregistré/);assert.ok(!m.text.includes(png))}
 await db.exec('reset role;set role anon');await assert.rejects(()=>db.query('select logo,billing_address from prime_pass.subscriptions'),/permission denied/);await db.exec('reset role;set role service_role')
})
