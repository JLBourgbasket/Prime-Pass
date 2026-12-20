import {createClient} from 'npm:@supabase/supabase-js@2.57.4'
const headers={'Access-Control-Allow-Origin':'https://primepassentreprise.netlify.app','Access-Control-Allow-Headers':'content-type,apikey,authorization','Cache-Control':'no-store'}
const reply=(status:number,code?:string)=>Response.json({code,time:Date.now()},{status,headers})
const bytes=(s:string)=>Uint8Array.from(atob(s),c=>c.charCodeAt(0))
Deno.serve(async req=>{
 if(req.method==='OPTIONS')return new Response(null,{headers})
 if(req.method!=='POST'||Number(req.headers.get('content-length'))>2048)return reply(400)
 try{
  const {id,secret,pub,nonce,time,sig}=await req.json()
  if(![id,nonce].every(v=>typeof v==='string'&&/^[a-f0-9-]{36}$/.test(v))||
   typeof pub!=='string'||pub.length!==88||typeof sig!=='string'||sig.length!==88||
   typeof secret!=='string'||secret.length>72||!Number.isSafeInteger(time))return reply(400)
  const key=await crypto.subtle.importKey('raw',bytes(pub),{name:'ECDSA',namedCurve:'P-256'},false,['verify'])
  const msg=new TextEncoder().encode(JSON.stringify(['prime-mobile-v1',id,secret,nonce,time]))
  if(!await crypto.subtle.verify({name:'ECDSA',hash:'SHA-256'},key,bytes(sig),msg))return reply(403)
  if(Math.abs(Date.now()-time)>30000)return reply(409)
  const db=createClient(Deno.env.get('SUPABASE_URL')!,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')||JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS')||'{}').default)
  const {data,error}=await db.rpc('mobile_issue',{p_id:id,p_secret:secret,p_pub:pub,p_nonce:nonce,p_time:time})
  if(error)return reply(503)
  return data?reply(200,data):reply(403)
 }catch{return reply(400)}
})
