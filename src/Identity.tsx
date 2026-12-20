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

function image(token:string) {
  const qr=new QRCode(4,0)
  qr.addData('PP1:'+token)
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
    if(operation==='rotate' && !confirm('Renouveler ce QR code et invalider son ancien identifiant chez Prime ?'))return
    setBusy(true)
    try{
      const {data,error}=await supabase.rpc('wallet_manage',{card:token,operation})
      if(error)throw error
      setStatus(data)
      if(operation==='rotate') location.reload()
    }catch{setStatus('Carte indisponible. Vérifiez le contrat et votre connexion.')}
    finally{setBusy(false)}
  }
  const src=open && token ? image(token) : ''
  return <div>
    <small>{date ? date.split('-').reverse().join('/') : 'Naissance à compléter'}</small>
    {token && <div><button type="button" className="link-button" aria-expanded={open}
      onClick={()=>{if(!open)void manage('status');setOpen(!open)}}>{open?'Masquer':'Afficher'} le QR code</button>
      {src && <div><img width="205" height="205" src={src} alt={'QR individuel de '+name}/>
        <br/><a href={src} download={'Prime-'+name+'.svg'}>Télécharger le QR</a>
        <p role="status">{status}</p>
        <button type="button" className="link-button" disabled={busy} onClick={()=>manage('resend')}>Renvoyer le QR code par e-mail</button>
        <br/><button type="button" className="link-button danger-text" disabled={busy} onClick={()=>manage('rotate')}>Renouveler le QR code</button>
      </div>}
    </div>}
  </div>
}
