import {createClient} from 'npm:@supabase/supabase-js@2.57.4'
import nodemailer from 'npm:nodemailer@10.2.1'


const env=(k:string)=>Deno.env.get(k)||''
Deno.serve(async req=>{
 const nonce=req.headers.get('x-prime-job')||''
 if(req.method!=='POST'||!/^[0-9a-f-]{36}$/i.test(nonce))return new Response(null,{status:403})
 try{
  const db=createClient(env('SUPABASE_URL'),env('SUPABASE_SERVICE_ROLE_KEY')||JSON.parse(env('SUPABASE_SECRET_KEYS')||'{}').default)
  const auth=await db.rpc('prime_qr_job',{nonce})
  if(auth.error||!auth.data)return new Response(null,{status:403})
  const host=env('SMTP_HOST'),user=env('SMTP_USER'),pass=env('SMTP_PASSWORD').replace(/\s/g,''),address=env('SMTP_FROM')
  if(!host||!user||!pass||!address||Number(env('SMTP_PORT'))!==465)return new Response(null,{status:503})
  const smtp=nodemailer.createTransport({host,port:465,secure:true,auth:{user,pass},disableFileAccess:true,
    disableUrlAccess:true,connectionTimeout:10000,greetingTimeout:10000,socketTimeout:15000,tls:{minVersion:'TLSv1.2'}})
  if((await req.json()).probe){await smtp.verify();return new Response(null,{status:204})}
  const start=Date.now()
  for(let i=0;i<10 && Date.now()-start<30000;i++){
   const {data:c,error}=await db.rpc('wallet_next')
   if(error)throw error
   if(!c)break
   let ok=false
   try{
    const {data:invite,error:issueError}=await db.rpc('mobile_invite',{p_card:c.token,p_ticket:c.ticket})
    if(issueError||!invite)throw Error()
    const url='https://primepassentreprise.netlify.app/carte?id='+invite.id+(invite.secret?'#'+invite.secret:'')
    const instructions=invite.secret?'Ouvrez ce lien dans Safari ou Chrome sur votre smartphone dans les 48 heures. Appuyez sur « Activer sur ce téléphone ». Gardez ensuite la page dans vos favoris.':'Ouvrez ce lien dans le navigateur déjà activé sur votre smartphone.'
    const name=String(c.holder).replace(/[&<>"']/g,(s)=>'&#'+s.charCodeAt(0)+';')
    const note='Votre QR se renouvelle toutes les 10 secondes. Gardez ce lien confidentiel. En cas de changement de téléphone, contactez votre gestionnaire. Ce code ne déverrouille pas les portes.'
    const info=await smtp.sendMail({from:{name:'Prime Sport Santé',address},to:{name:'',address:c.email},
     subject:'Votre carte mobile · '+c.offer,messageId:'<mail-'+c.ticket+'@primesportsante.fr>',
     text:['Bonjour '+c.holder+',',instructions,url,note,'Prime Sport Santé'].join('\n\n'),
     html:'<div style="font:16px Arial;color:#061629;max-width:480px;margin:auto"><h2>'+c.offer+'</h2><p>Bonjour '+name+',</p><p>'+instructions+'</p><p><a style="display:inline-block;background:#061629;color:white;padding:16px;border-radius:10px" href="'+url+'">Ouvrir ma carte</a></p><p>'+note+'</p><strong>Prime Sport Santé</strong></div>'})
    ok=!!info.accepted?.length
   }finally{
    const done=await db.rpc('wallet_finish',{card:c.token,ticket:c.ticket,ok})
    if(done.error)throw done.error
   }
   if(!ok)throw Error()
  }
  return new Response(null,{status:204})
 }catch{return new Response(null,{status:500})}
})
