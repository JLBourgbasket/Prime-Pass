import {createClient} from 'npm:@supabase/supabase-js@2.57.4'
import nodemailer from 'npm:nodemailer@10.2.1'
import QRCode from 'npm:qrcode@1.5.4'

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
  if((await req.json()).probe){await QRCode.toBuffer('PP1:'+nonce,{type:'png'});await smtp.verify();return new Response(null,{status:204})}
  const start=Date.now()
  for(let i=0;i<10 && Date.now()-start<30000;i++){
   const {data:c,error}=await db.rpc('wallet_next')
   if(error)throw error
   if(!c)break
   let ok=false
   try{
    const content=await QRCode.toBuffer('PP1:'+c.token,{type:'png',width:600,margin:4,errorCorrectionLevel:'M'})
    const cid=c.ticket+'@primesportsante.fr'
    const name=String(c.holder).replace(/[&<>"']/g,(s)=>'&#'+s.charCodeAt(0)+';')
    const info=await smtp.sendMail({from:{name:'Prime Sport Santé',address},to:{name:'',address:c.email},
     subject:'Votre QR code personnel · '+c.offer,messageId:'<mail-'+cid+'>',
     text:'Bonjour '+c.holder+',\n\nVotre QR code '+c.offer+' est joint à ce message. Conservez-le sur votre téléphone pour vous identifier chez Prime. Il est personnel et ne permet pas d’ouvrir les portes.\n\nL’équipe Prime Sport Santé',
     html:'<div style="font:16px Arial;color:#061629;max-width:480px;margin:auto;text-align:center"><h2>'+c.offer+'</h2><p>Bonjour '+name+',</p><p>Voici votre QR code personnel. Enregistrez l’image jointe sur votre téléphone pour la présenter chez Prime.</p><img width="260" alt="Votre QR code Prime" src="cid:'+cid+'"><p>Gardez ce code confidentiel. Il ne permet pas d’ouvrir les portes.</p><strong>Prime Sport Santé</strong></div>',
     attachments:[{filename:'Prime-QR.png',content,contentType:'image/png',cid,contentDisposition:'inline'},
       {filename:'Mon-QR-Prime.png',content,contentType:'image/png',contentDisposition:'attachment'}]})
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
