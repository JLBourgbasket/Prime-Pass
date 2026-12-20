import {before,after,test} from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import {PGlite} from '@electric-sql/pglite'
const db=new PGlite(),admin=randomUUID(),user=randomUUID();let company,person,oldContract,vip=randomUUID(),today
const rpc=async(name,actor,action,data={})=>(await db.query(`select public.${name}($1,$2,$3) r`,[actor,action,JSON.stringify(data)])).rows[0].r
const main=(a,d,actor=admin)=>rpc('prime_pass_execute',actor,a,d),life=(a,d,actor=admin)=>rpc('prime_pass_lifecycle',actor,a,d)
before(async()=>{
 await db.exec('create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create table auth.users(id uuid primary key)')
 for(const f of ['prime_pass_v2.sql','vip_sales.sql','subscriptions.sql','admin_discounts.sql'])await db.exec(await readFile(new URL('../supabase/'+f,import.meta.url),'utf8'))
 await db.exec('create table public.prime_pass_updates(company_id uuid primary key references prime_pass.companies(id),revision bigint default 1);grant all on public.prime_pass_updates to service_role')
 await db.exec(await readFile(new URL('../supabase/client_lifecycle.sql',import.meta.url),'utf8'))
 await db.query('insert into auth.users values($1),($2)',[admin,user]);await db.query("insert into prime_pass.accounts(user_id,role) values($1,'prime_admin')",[admin]);await db.exec('set role service_role')
 today=(await db.query("select (now() at time zone 'Europe/Paris')::date::text d")).rows[0].d
 company=(await main('create_company',{name:'Life Test',contact_name:'Contact',email:'life@example.com',phone:'0102030405',auth_user_id:user,request_id:randomUUID(),starts_on:today,ends_on:'2030-12-31',daily_rights:1,paid_amount:2690})).id
 await main('add_beneficiary',{company_id:company,first_name:'Alice',last_name:'Test'},user);const s=await main('snapshot',{},user);person=s.beneficiaries[0].id;oldContract=s.contracts[0].id
 await main('claim',{company_id:company,beneficiary_id:person,access_date:today,request_id:randomUUID()},user)
 await main('record_cryo',{company_id:company,beneficiary_id:person,performed_on:today,request_id:randomUUID()})
 await main('save_vip',{id:vip,first_name:'VIP',last_name:'Life',profile:'individual',duo:false,starts_on:today,ends_on:'2030-12-31',paid_amount:1890,active:true})
})
test('individual identities survive migration, corrections and alternating duo changes',async()=>{
 await db.exec('reset role')
 await db.exec(`alter table auth.users add column email text,add column email_confirmed_at timestamptz; create function auth.uid() returns uuid language sql as 'select current_setting(''app.uid'')::uuid'`)
 for(const f of ['plus_business_billing','plus_business_duo','test_companies','test_snapshot_isolation','individual_identity'])
   await db.exec(await readFile(new URL('../supabase/'+f+'.sql',import.meta.url),'utf8'))
 await db.exec('set role service_role')
 const snap=()=>main('snapshot',{})
 const first=await snap(), previous=first.beneficiaries[0]
 assert.equal(previous.birth_date,null)
 assert.ok(previous.qr_token)
 const personData={id:person,company_id:company,first_name:'Alice',last_name:'Test',active:true,birth_date:'1992-02-29'}
 await main('update_beneficiary',personData,user)
 await main('add_beneficiary',{...personData,member_email:'sam@example.com',first_name:'Sam'},user)
 await assert.rejects(main('update_beneficiary',{...personData,birth_date:'2099-01-01'},user))
 await assert.rejects(main('update_beneficiary',{...personData,birth_date:'1991-02-29'},user))
 const data={id:vip,first_name:'VIP',last_name:'Life',profile:'individual',duo:true,starts_on:today,ends_on:'2030-12-31',paid_amount:2690,active:true,birth_date:'1990-01-01',duo_first_name:'Lou',duo_last_name:'Test',duo_birth_date:'1985-03-15'}
 await main('save_vip',data)
 const {beneficiaries,vips}=await snap(), v=vips[0]
 assert.equal(v.birth_date,data.birth_date)
 assert.equal(v.duo_birth_date,data.duo_birth_date)
 assert.equal(v.qr_token,first.vips[0].qr_token)
 assert.ok(v.duo_qr_token)
 assert.equal(new Set([...beneficiaries.map(b=>b.qr_token),v.qr_token,v.duo_qr_token]).size,4)
 assert.equal(beneficiaries.find(b=>b.id===person).qr_token,previous.qr_token)
 assert.ok(beneficiaries.every(b=>b.birth_date===personData.birth_date))
 await main('save_vip',data)
 assert.equal((await snap()).vips[0].duo_qr_token,v.duo_qr_token)
 await main('save_vip',{...data,duo:false})
 assert.equal((await snap()).vips[0].duo_qr_token,null)
 await main('save_vip',data)
 assert.notEqual((await snap()).vips[0].duo_qr_token,v.duo_qr_token)
 assert.deepEqual((await main('snapshot',{},user)).vips,[])
})
test('public subscription keeps both birth dates through activation',async()=>{
 const sub=(actor,action,data)=>rpc('prime_pass_subscriptions',actor,action,data)
 const id=randomUUID()
 const p={first_name:'Lia',member_email:'lia@example.com',duo_member_email:'leo@example.com',last_name:'Test',birth_date:'1990-02-01',duo:true,duo_first_name:'Leo',duo_last_name:'Test',duo_birth_date:'1991-04-03'}
 const result=await sub(null,'submit',{id,offer:'individual',company_name:'',contact_name:'Lia Test',email:'lia@example.com',phone:'0102030405',quantity:1,participants:[p],consent:true,website:'',ip_hash:randomUUID()})
 assert.equal(result.qr_token,undefined)
 await sub(admin,'activate',{id,starts_on:today,ends_on:'2030-12-31',paid_amount:'2690'})
 const s=await main('snapshot',{}),v=s.vips.find(x=>x.first_name==='Lia')
 assert.equal(v.birth_date,p.birth_date)
 assert.equal(v.duo_birth_date,p.duo_birth_date)
 assert.notEqual(v.qr_token,v.duo_qr_token)
 assert.doesNotMatch(JSON.stringify(s.audit),/qr_token|birth_date/)
})
test('wallet dispatch separates duo and company, excludes unaddressed records and renews only one card',async()=>{
 const jobs=[]
 for(let i=0;i<4;i++){
  const j=(await db.query('select public.wallet_next() j')).rows[0].j
  if(!j)break
  jobs.push(j)
  await db.query('select public.wallet_finish($1,$2,true)',[j.token,j.ticket])
 }
 assert.deepEqual(jobs.map(x=>x.email).sort(),['leo@example.com','lia@example.com','sam@example.com'])
 const leo=jobs.find(x=>x.email==='leo@example.com')
 await db.exec("reset role; set app.uid='"+user+"'; set role authenticated")
 await assert.rejects(db.query("select public.wallet_manage($1,'rotate')",[leo.token]))
 await assert.rejects(db.query("select public.wallet_next()"))
 await db.exec("reset role; set app.uid='"+admin+"'; set role authenticated")
 await db.query("select public.wallet_manage($1,'rotate')",[leo.token])
 await db.exec('reset role;set role service_role')
 const j=(await db.query('select public.wallet_next() j')).rows[0].j
 assert.equal(j.email,leo.email)
 assert.notEqual(j.token,leo.token)
 assert.equal((await db.query('select public.wallet_next() j')).rows[0].j,null)
})
test('company intake requires admin activation before member write',async()=>{
 const id=randomUUID(),uid=randomUUID()
 await db.exec('reset role')
 await db.query('insert into auth.users(id) values($1)',[uid])
 await db.exec('set role service_role')
 const sub=(actor,action,data)=>rpc('prime_pass_subscriptions',actor,action,data)
 await sub(null,'submit',{id,company_name:'Test entreprise',contact_name:'Test contact',phone:'0102030405',offer:'company',email:'ent@example.com',quantity:1,participants:[],consent:true,website:'',ip_hash:randomUUID(),billing_address:'Adresse entreprise test'})
 const data={first_name:'Jean',last_name:'Test',birth_date:'1982-01-01',member_email:'jean@example.com',company_id:company}
 for(const action of ['add_beneficiary','update_beneficiary'])await assert.rejects(main(action,{...data,id:person},uid))
 const terms={id,auth_user_id:uid,starts_on:today,ends_on:'2030-12-31',paid_amount:2690}
 await assert.rejects(sub(user,'activate',terms))
 const res=await sub(admin,'activate',terms)
 data.company_id=res.linked_records[0].company_id
 await main('add_beneficiary',data,uid)
 let b=(await main('snapshot',{},uid)).beneficiaries[0]
 assert.equal(b.member_email,data.member_email)
 await main('update_beneficiary',{...data,id:b.id,active:true,member_email:'updated@example.com'},uid)
 assert.equal((await main('snapshot',{},uid)).beneficiaries[0].member_email,'updated@example.com')
 await assert.rejects(main('update_beneficiary',{...data,id:b.id,active:true},user))
})
test('mobile binding, replay, rotation, expiration and revocation',async()=>{
 await db.exec('reset role')
 await db.exec(await readFile(new URL('../supabase/mobile_qr.sql',import.meta.url),'utf8'))
 await db.exec('set role anon')
 await assert.rejects(db.query("select public.mobile_consume('PP2:test')"))
 await db.exec('reset role;set role service_role')
 const one=async(q,args=[])=>(await db.query('select '+q+' as r',args)).rows[0].r
 const j=await one('public.wallet_next()')
 const invite=()=>one('public.mobile_invite($1,$2)',[j.token,j.ticket])
 const old=await invite(),a=await invite()
 const issue=(s,key='a',nonce=randomUUID())=>one('public.mobile_issue($1,$2,$3,$4,$5)',[a.id,s,key.repeat(88),nonce,Date.now()])
 const consume=(code)=>one('public.mobile_consume($1)',['PP2:'+code])
 assert.equal(await issue(old.secret),null)
 const n=randomUUID(),first=await issue(a.secret,'a',n)
 assert.ok(first)
 assert.equal(await issue(a.secret,'a',n),null)
 assert.equal(await issue(a.secret,'b'),null)
 assert.equal((await invite()).secret,null)
 const second=await issue('')
 assert.notEqual(second,first)
 assert.equal(await consume(first),null)
 assert.equal(await consume(second),j.token)
 assert.equal(await consume(second),null)
 const third=await issue('')
 await db.exec('reset role')
 await db.query("update prime_pass.mobile_cards set expires=now()-interval '1 second' where device=$1",[a.id])
 assert.equal(await consume(third),null)
 const last=await issue('')
 await db.exec("set app.uid='"+admin+"'; set role authenticated")
 await db.query("select public.wallet_manage($1,'rotate')",[j.token])
 await db.exec('reset role;set role service_role')
 assert.equal(await consume(last),null)
 assert.equal(await issue(''),null)
})
