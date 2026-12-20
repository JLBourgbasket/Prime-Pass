import { supabase } from './lib/supabase'
import { useState } from 'react'
import { parisToday } from './lib/model'
import QRCode from './vendor/qr.js'

export function Birth({date, duo=false, required=true, change}: {
  date?: string|null, duo?: boolean, required?: boolean, change?: (value:string)=>void
}) {
  return <label className="field">Date de naissance {duo ? 'de la personne associée' : ''}
    <input type="date" name={duo?'duo_birth_date':'birth_date'} required={required}
      min="1900-01-01" max={parisToday()} defaultValue={date || ''}
      onChange={event=>change?.(event.target.value)}/>
  </label>
}

export function image(token:string) {
  const qr=new QRCode(4,0)
  qr.addData('PP2:'+token)
  qr.make()
  const size=qr.getModuleCount()
  let path=''
  for(let y=0;y<size;y++) for(let x=0;x<size;x++)
    if(qr.isDark(y,x)) path+='M'+(x+4)+' '+(y+4)+'h1v1h-1z'
  const side=size+8
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="492" height="492" viewBox="0 0 '+side+' '+side+'" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="white"/><path d="'+path+'"/></svg>'
  return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg)
}

export function Card({name,date,token}:{name:string,date?:string|null,token?:string|null}) {
  const [open,setOpen]=useState(false)
  const [status,setStatus]=useState('')
  const [busy,setBusy]=useState(false)
  async function manage(operation:string){
    if(!supabase || new URLSearchParams(location.search).has('demo'))return setStatus('Indisponible en démonstration')
    if(operation==='rotate' && !confirm('Déconnecter l’ancien téléphone et envoyer un nouveau lien à l’adresse enregistrée ?'))return
    setBusy(true)
    try{
      const {data,error}=await supabase.rpc('wallet_manage',{card:token,operation})
      if(error)throw error
      setStatus(data)
      if(operation==='rotate') location.reload()
    }catch{setStatus('Carte indisponible. Vérifiez le contrat et votre connexion.')}
    finally{setBusy(false)}
  }

  return <div>
    <small>{date ? date.split('-').reverse().join('/') : 'Naissance à compléter'}</small>
    {token && <div><button type="button" className="link-button" aria-expanded={open}
      onClick={()=>{if(!open)void manage('status');setOpen(!open)}}>{open?'Masquer':'Gérer'} le lien de {name}</button>
      {open && <div>
        <p role="status">{status}</p>
        <button type="button" className="link-button" disabled={busy} onClick={()=>manage('resend')}>Renvoyer le lien par e-mail</button>
        <br/><button type="button" className="link-button danger-text" disabled={busy} onClick={()=>manage('rotate')}>Réinitialiser le téléphone</button>
      </div>}
    </div>}
  </div>
}
