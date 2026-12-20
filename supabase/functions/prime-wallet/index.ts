import {createClient} from 'npm:@supabase/supabase-js@2.57.4'
import nodemailer from 'npm:nodemailer@10.2.1'
import {PKPass} from 'npm:passkit-generator@3'
import {Buffer} from 'node:buffer'
import {createSign,timingSafeEqual} from 'node:crypto'
import {icons} from './icons.ts'

function env(k:string){
 const v=Deno.env.get(k)
 if(!v)throw Error('Missing configuration')
 return v
}
type Card={token:string,ticket:string,email:string,holder:string,offer:string}
const label=(value:string)=>({defaultValue:{language:'fr-FR',value}})
const encode=(value:unknown)=>Buffer.from(JSON.stringify(value)).toString('base64url')
function build(c:Card){
 const barcode='PP1:'+c.token
 const pem=(key:string)=>Buffer.from(env(key),'base64')
 const pass=new PKPass({...icons},{
  signerCert:pem('APPLE_CERT_B64'),signerKey:pem('APPLE_KEY_B64'),wwdr:pem('APPLE_WWDR_B64'),
  signerKeyPassphrase:Deno.env.get('APPLE_KEY_PASSWORD')
 },{
  passTypeIdentifier:env('APPLE_PASS_TYPE'),teamIdentifier:env('APPLE_TEAM'),
  serialNumber:c.token,organizationName:'Prime Sport Santé',description:c.offer,
  backgroundColor:'rgb(4, 15, 36)',foregroundColor:'rgb(255, 255, 255)',
  labelColor:'rgb(50, 202, 212)',logoText:'Prime Sport Santé',sharingProhibited:true
 })
 pass.type='generic'
 pass.primaryFields.push({key:'offer',label:'CARTE DE MEMBRE',value:c.offer})
 pass.secondaryFields.push({key:'holder',label:'BÉNÉFICIAIRE',value:c.holder})
 pass.setBarcodes({format:'PKBarcodeFormatQR',message:barcode,messageEncoding:'iso-8859-1'})
 const google=JSON.parse(pem('GOOGLE_SERVICE_B64').toString())
 const classId=env('GOOGLE_WALLET_CLASS')
 const obj={id:classId.split('.')[0]+'.prime_'+c.token,classId,state:'ACTIVE',
  cardTitle:label('Prime Sport Santé'),header:label(c.holder),subheader:label(c.offer),
  hexBackgroundColor:'#040F24',barcode:{type:'QR_CODE',value:barcode}}
 const body=encode({alg:'RS256',typ:'JWT'})+'.'+encode({iss:google.client_email,aud:'google',typ:'savetowallet',
  iat:Math.floor(Date.now()/1000),origins:['https://primepassentreprise.netlify.app'],payload:{genericObjects:[obj]}})
 const signature=createSign('RSA-SHA256').update(body).sign(google.private_key,'base64url')
 const link='https://pay.google.com/gp/v/save/'+body+'.'+signature
 return {from:{name:'Prime Sport Santé',address:env('SMTP_FROM')},to:{name:'',address:c.email},
  subject:'Votre carte individuelle '+c.offer,
  messageId:'<'+c.ticket+'@primesportsante.fr>',
  text:'Bonjour '+c.holder+',\n\nVotre carte '+c.offer+' est prête.\n\nSur iPhone, ouvrez la pièce jointe Prime.pkpass pour l’ajouter à Apple Wallet.\n\nSur Android, ajoutez-la à Google Wallet en suivant ce lien :\n'+link+'\n\nCette carte est personnelle. Présentez-la pour vous identifier chez Prime. Elle ne permet pas de déverrouiller les portes.\n\nL’équipe Prime Sport Santé',
  attachments:[{filename:'Prime.pkpass',contentType:'application/vnd.apple.pkpass',content:pass.getAsBuffer()}]}
}
Deno.serve(async req=>{
 const secret=Deno.env.get('WALLET_WORKER_SECRET')||''
 const supplied=req.headers.get('x-wallet-secret')||''
 if(req.method!=='POST'||secret.length<32||Buffer.byteLength(supplied)!==Buffer.byteLength(secret)||
  !timingSafeEqual(Buffer.from(secret),Buffer.from(supplied)))return new Response(null,{status:403})
 if(Deno.env.get('WALLET_ENABLED')!=='true')return new Response(null,{status:503})
 try{
  const db=createClient(env('SUPABASE_URL'),env('SUPABASE_SERVICE_ROLE_KEY'))
  const smtp=nodemailer.createTransport({host:env('SMTP_HOST'),port:465,secure:true,
   auth:{user:env('SMTP_USER'),pass:env('SMTP_PASSWORD').replace(/\s/g,'')},
   disableFileAccess:true,disableUrlAccess:true,connectionTimeout:10000,socketTimeout:15000})
  const start=Date.now()
  for(let i=0;i<10 && Date.now()-start<30000;i++){
   const {data:c,error}=await db.rpc('wallet_next')
   if(error)throw error
   if(!c)break
   let ok=false
   try{ok=!!(await smtp.sendMail(build(c))).accepted?.length}
   finally{
    const done=await db.rpc('wallet_finish',{card:c.token,ticket:c.ticket,ok})
    if(done.error)throw done.error
   }
   if(!ok)throw Error()
  }
  return new Response(null,{status:204})
 }catch{return new Response(null,{status:500})}
})
