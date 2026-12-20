import {useEffect,useState} from 'react'
import {image} from './Identity'

const base64=(b:ArrayBuffer)=>btoa(String.fromCharCode(...new Uint8Array(b)))
const id=new URLSearchParams(location.search).get('id')||''
let secret=location.hash.slice(1)
const valid=/^[a-f0-9-]{36}$/.test(id)
const denied='Lien expiré, carte désactivée ou déjà liée à un autre navigateur. Utilisez le navigateur d’origine ou contactez votre gestionnaire.'
async function device(create:boolean):Promise<CryptoKeyPair|undefined>{
 const db=await new Promise<IDBDatabase>((resolve,reject)=>{
  const req=indexedDB.open('prime-card-keys',1)
  req.onupgradeneeded=()=>req.result.createObjectStore('keys')
  req.onsuccess=()=>resolve(req.result)
  req.onerror=()=>reject(req.error)
 })
 try{
  const fresh=create?await crypto.subtle.generateKey({name:'ECDSA',namedCurve:'P-256'},false,['sign','verify']):undefined
  return await new Promise<CryptoKeyPair|undefined>((resolve,reject)=>{
   const tx=db.transaction('keys',create?'readwrite':'readonly')
   const store=tx.objectStore('keys'),req=store.get(id)
   req.onsuccess=()=>{if(!req.result&&fresh)store.add(fresh,id)}
   tx.oncomplete=()=>resolve(req.result||fresh)
   tx.onabort=()=>reject(tx.error)
  })
 }finally{db.close()}
}

export default function Mobile(){
 const [active,setActive]=useState(false),[code,setCode]=useState(''),[seconds,setSeconds]=useState(0)
 const [message,setMessage]=useState(valid?'Vérification de la carte…':'Ouvrez le lien reçu par e-mail.')
 const [activate,setActivate]=useState(false)
 useEffect(()=>{
  if(!valid)return
  let stopped=false,generation=0,offset=0
  let timer:number,clock:number
  function clear(){
   generation++
   window.clearTimeout(timer);window.clearInterval(clock)
   setCode('')
  }
  async function refresh(){
   clear()
   if(document.hidden||stopped)return
   const seq=generation
   const alive=()=>!stopped&&seq===generation
   try{
    const pair=await device(active)
    if(!alive())return
    if(!pair){
     if(!/iPhone|Android.*Mobile|iPod/i.test(navigator.userAgent)){setMessage('Ouvrez ce lien sur votre smartphone pour activer la carte.');return}
     setActivate(!!secret)
     setMessage(secret?'Activez votre carte dans le navigateur que vous utiliserez à chaque visite. Évitez la navigation privée.':denied)
     return
    }
    const pub=base64(await crypto.subtle.exportKey('raw',pair.publicKey))
    const nonce=crypto.randomUUID(),time=Date.now()+offset
    const msg=new TextEncoder().encode(JSON.stringify(['prime-mobile-v1',id,secret,nonce,time]))
    const sig=base64(await crypto.subtle.sign({name:'ECDSA',hash:'SHA-256'},pair.privateKey,msg))
    if(!alive())return
    const start=Date.now()
    const res=await fetch(import.meta.env.VITE_SUPABASE_URL+'/functions/v1/prime-mobile',{
      method:'POST',cache:'no-store',referrerPolicy:'no-referrer',signal:AbortSignal.timeout(9000),
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+import.meta.env.VITE_MOBILE_ANON_JWT,apikey:import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY},
      body:JSON.stringify({id,secret,pub,nonce,time,sig})})
    const data=await res.json()
    if(!alive())return
    if(res.status===409){offset=data.time-Date.now();timer=window.setTimeout(refresh,200);return}
    if(res.status===403){setMessage(denied);return}
    if(!res.ok||!data.code||Date.now()-start>=10000)throw Error()
    secret=''
    if(location.hash)history.replaceState(null,'',location.pathname+location.search)
    const remaining=()=>Math.max(0,10000-(Date.now()-start))
    setMessage('');setSeconds(Math.ceil(remaining()/1000));setCode(image(data.code))
    clock=window.setInterval(()=>{setSeconds(Math.ceil(remaining()/1000));if(!remaining())setCode('')},200)
    timer=window.setTimeout(refresh,remaining())
   }catch{
    if(alive()){setMessage('Carte indisponible. Vérifiez la connexion et le stockage du navigateur. Nouvelle tentative automatique.');timer=window.setTimeout(refresh,5000)}
   }
  }
  document.addEventListener('visibilitychange',refresh)
  void refresh()
  return ()=>{stopped=true;clear();document.removeEventListener('visibilitychange',refresh)}
 },[active])
 return <main className="login" style={{textAlign:'center',maxWidth:440,margin:'4vh auto',padding:20}}>
  <img className="login-logo" src="/prime-logo.webp" alt="Prime Sport Santé"/>
  <h1>Ma carte Prime</h1>
  {message && <p role="status">{message}</p>}
  {activate&&!active&&<button className="primary full" onClick={()=>{setActivate(false);setActive(true);setMessage('Activation…')}}>Activer sur ce téléphone</button>}
  {code&&seconds>0?<><img style={{width:'100%',maxWidth:328}} src={code} alt="QR code personnel temporaire"/>
   <p>Renouvellement dans {seconds} s</p><progress value={seconds} max={10}/>
   <p>Ajoutez cette page aux favoris de ce navigateur.</p></>:!message&&<p>Renouvellement…</p>}
  <p className="small">Identification uniquement · Ce QR ne déverrouille pas les portes.</p>
 </main>
}
