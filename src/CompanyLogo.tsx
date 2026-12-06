import {prepareLogo} from './lib/logo'
import {useEffect,useId,useRef,useState} from 'react'
import type {ClipboardEvent} from 'react'
export default function CompanyLogo({ logo, onChange, publicOnly=false, onBusyChange }: { logo: string | null; onChange: (s: string | null) => void; publicOnly?:boolean;onBusyChange?:(busy:boolean)=>void }) {
  const [error, setError] = useState(''), [hint, setHint] = useState('')
  const fileId=useId()
  const pasteButton = useRef<HTMLButtonElement>(null)
  const [processing,setProcessing]=useState(false)
  const sequence=useRef(0)
  useEffect(()=>()=>{sequence.current++;onBusyChange?.(false)},[onBusyChange])
  async function importImage(file: Blob) {
    const current=++sequence.current
    setError('');setHint('Optimisation du logo…');setProcessing(true);onBusyChange?.(true)
    try {
      const result=await prepareLogo(file,publicOnly)
      if(current!==sequence.current)return
      onChange(result.dataUrl)
      setHint(result.optimized?'Logo importé et optimisé automatiquement.':'Logo importé.')
    } catch(e) {if(current===sequence.current){setError(e instanceof Error?e.message:'Import du logo impossible.');setHint('')}}
    finally {if(current===sequence.current){setProcessing(false);onBusyChange?.(false)}}
  }
  function paste(event: ClipboardEvent<HTMLDivElement>) {
    const file = Array.from(event.clipboardData.items).find(item => item.kind === 'file' && item.type.startsWith('image/'))?.getAsFile()
    if (file) { event.preventDefault(); importImage(file) }
    else if (event.target === pasteButton.current) {
      event.preventDefault(); setError('Copiez une image, puis collez-la ici. Un lien ou du texte ne suffit pas.')
    }
  }
  async function readClipboard() {
    setError(''); setHint('Vous pouvez aussi utiliser Ctrl + V ou Cmd + V sur ce bouton.')
    pasteButton.current?.focus()
    if (!navigator.clipboard?.read) return
    try {
      const items = await navigator.clipboard.read()
      for (const item of items) {
        const type = item.types.find(type => (publicOnly?['image/png','image/jpeg']:['image/png','image/jpeg','image/webp']).includes(type))
        if (type) { importImage(await item.getType(type)); return }
      }
      setError('Le presse-papiers ne contient pas d’image. Copiez le logo lui-même, puis réessayez.')
    } catch { setHint('Le navigateur ne permet pas le collage direct. Appuyez sur Ctrl + V ou Cmd + V sur ce bouton, ou choisissez un fichier.') }
  }
  return <div onPaste={paste}><div className="field"><label htmlFor={fileId}>Logo de l’entreprise (facultatif)</label>
    <input id={fileId} type="file" disabled={processing} accept={publicOnly?"image/png,image/jpeg":"image/png,image/jpeg,image/webp"} onChange={e => { const file = e.target.files?.[0]; if (file) void importImage(file);e.target.value='' }}/>
    <div><button ref={pasteButton} type="button" className="secondary" disabled={processing} onClick={() => void readClipboard()}>Coller un logo</button></div>
    <small>{publicOnly?'PNG ou JPG':'PNG, JPG ou WebP'} · 5 Mo maximum · optimisation automatique · collage avec Ctrl + V ou Cmd + V sur le bouton</small>
    {logo && <div className="logo-line"><img src={logo} alt="Aperçu du logo"/><button type="button" className="link-button" onClick={() => { sequence.current++;setProcessing(false);onBusyChange?.(false);onChange(null); setHint(''); setError('') }}>Retirer</button></div>}
    {hint && <small role="status">{hint}</small>}{error && <span role="alert" className="error-text">{error}</span>}
  </div></div>
}
