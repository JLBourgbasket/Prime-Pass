import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from './lib/supabase'

export default function AdminMfa({onVerified,onLogout}:{onVerified:()=>void,onLogout:()=>void}) {
  const [factors,setFactors]=useState<{id:string;friendly_name?:string}[]>([])
  const [selected,setSelected]=useState(''),[qr,setQr]=useState('')
  const [ready,setReady]=useState(false)
  const [code,setCode]=useState(''),[busy,setBusy]=useState(false),[error,setError]=useState('')
  const sequence=useRef(0)
  useEffect(()=>{
    let alive=true
    void supabase!.auth.mfa.listFactors().then(({data,error})=>{
      if(!alive)return
      if(error){setError('Impossible de vérifier les méthodes de sécurité. Réessayez.');return}
      setFactors(data.totp);setSelected(data.totp[0]?.id || '');setReady(true)
    })
    return ()=>{alive=false;sequence.current++}
  },[])
  async function enroll(){
    setBusy(true);setError('');const seq=++sequence.current
    try{
      // An explicit setup action may clean abandoned, unverified factors only.
      const listed=await supabase!.auth.mfa.listFactors();if(listed.error)throw listed.error
      for(const f of listed.data.all.filter(f=>f.factor_type==='totp'&&f.status==='unverified')){
        const r=await supabase!.auth.mfa.unenroll({factorId:f.id});if(r.error)throw r.error
      }
      const r=await supabase!.auth.mfa.enroll({factorType:'totp',friendlyName:'Administration Prime '+new Date().toISOString(),issuer:'Prime Sport Santé'})
      if(r.error)throw r.error
      if(seq!==sequence.current)return
      setSelected(r.data.id);setQr(r.data.totp.qr_code);setCode('')
    }catch{setError('Configuration indisponible. Réessayez ou contactez votre administrateur.')}
    finally{if(seq===sequence.current)setBusy(false)}
  }
  async function verify(e:FormEvent){
    e.preventDefault();if(!selected || busy)return
    setBusy(true);setError('')
    try{
      const r=await supabase!.auth.mfa.challengeAndVerify({factorId:selected,code})
      if(r.error)throw r.error
      setQr('');setCode('');onVerified()
    }catch{setError('Code refusé ou expiré. Saisissez le nouveau code de votre application.');setCode('')}
    finally{setBusy(false)}
  }
  return <main className="login">
    <h1>Protéger l’administration</h1>
    <p>Un code de votre application d’authentification est obligatoire pour accéder à la console Prime.</p>
    {!factors.length&&!qr&&<><p>Configurez Google Authenticator, Microsoft Authenticator ou une application compatible sur votre téléphone.</p>
      <button className="primary full" disabled={busy||!ready} onClick={()=>void enroll()}>Configurer la double authentification</button></>}
    {qr&&<><p>Scannez ce QR dans votre application d’authentification, puis saisissez le code à six chiffres. Gardez cette configuration confidentielle.</p>
      <img width="240" height="240" src={qr} alt="Configuration de votre application d’authentification"/>
      <button className="link-button" disabled={busy} onClick={()=>void enroll()}>Recommencer la configuration</button></>}
    {selected&&<form onSubmit={verify}>
      {factors.length>1&&<label className="field">Application d’authentification<select value={selected} onChange={e=>setSelected(e.target.value)}>{factors.map((f,i)=><option key={f.id} value={f.id}>Application {i+1}</option>)}</select></label>}
      <label className="field">Code à six chiffres<input autoComplete="one-time-code" inputMode="numeric" pattern="[0-9]{6}" maxLength={6} required value={code} onChange={e=>setCode(e.target.value.replace(/[^0-9]/g,''))}/></label>
      <button className="primary full" disabled={busy||code.length!==6}>{busy?'Vérification…':'Valider et ouvrir la console'}</button>
    </form>}
    {error&&<div role="alert" className="alert error">{error}</div>}
    <p className="small">Téléphone perdu : contactez le responsable Prime pour une récupération après vérification de votre identité. Un changement de mot de passe seul ne retire pas cette protection.</p>
    <button className="link-button" onClick={onLogout}>Se déconnecter</button>
  </main>
}
