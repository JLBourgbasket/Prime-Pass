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
  const acceptedTypes = publicOnly
    ? ['image/png', 'image/jpeg']
    : ['image/png', 'image/jpeg', 'image/webp']

  async function importImage(loadFile: () => Blob | Promise<Blob | null>) {
    const current = ++sequence.current
    setError(''); setHint('Lecture du logo…'); setProcessing(true); onBusyChange?.(true)
    try {
      const file = await loadFile()
      if (current !== sequence.current || !file) return
      setHint('Optimisation du logo…')
      const result = await prepareLogo(file, publicOnly)
      if (current !== sequence.current) return
      onChange(result.dataUrl)
      setHint(result.optimized ? 'Logo importé et optimisé automatiquement.' : 'Logo importé.')
    } catch (e) {
      if (current !== sequence.current) return
      setError(e instanceof Error ? e.message : 'Import du logo impossible.')
      setHint('')
    } finally {
      if (current === sequence.current) {
        setProcessing(false)
        onBusyChange?.(false)
      }
    }
  }

  function paste(event: ClipboardEvent<HTMLDivElement>) {
    const file = Array.from(event.clipboardData.files).find(file => acceptedTypes.includes(file.type))
    if (file) {
      event.preventDefault()
      void importImage(() => file)
    } else if (event.target === pasteButton.current) {
      event.preventDefault()
      setError('Copiez une image dans un format accepté, puis collez-la ici.')
    }
  }

  function readClipboard() {
    pasteButton.current?.focus()
    const keyboardHint = 'Utilisez Ctrl + V ou Cmd + V sur ce bouton, ou choisissez un fichier.'
    if (!navigator.clipboard?.read) {
      setError('')
      setHint(keyboardHint)
      return
    }
    void importImage(async () => {
      let items: ClipboardItems
      try {
        items = await navigator.clipboard.read()
      } catch {
        throw new Error(keyboardHint)
      }
      for (const item of items) {
        const type = item.types.find(type => acceptedTypes.includes(type))
        if (type) return item.getType(type)
      }
      throw new Error('Le presse-papiers ne contient pas d’image dans un format accepté.')
    })
  }
  return <div onPaste={paste}><div className="field"><label htmlFor={fileId}>Logo de l’entreprise (facultatif)</label>
    <input id={fileId} type="file" disabled={processing} accept={publicOnly?"image/png,image/jpeg":"image/png,image/jpeg,image/webp"} onChange={e => { const file = e.target.files?.[0]; if (file) void importImage(() => file);e.target.value='' }}/>
    <div><button ref={pasteButton} type="button" className="secondary" aria-busy={processing} onClick={readClipboard}>Coller un logo</button></div>
    <small>{publicOnly?'PNG ou JPG':'PNG, JPG ou WebP'} · 5 Mo maximum · optimisation automatique · collage avec Ctrl + V ou Cmd + V sur le bouton</small>
    {logo && <div className="logo-line"><img src={logo} alt="Aperçu du logo"/><button type="button" className="link-button" onClick={() => { sequence.current++;setProcessing(false);onBusyChange?.(false);onChange(null); setHint(''); setError('') }}>Retirer</button></div>}
    {hint && <small role="status">{hint}</small>}{error && <span role="alert" className="error-text">{error}</span>}
  </div></div>
}
