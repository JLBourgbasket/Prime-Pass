import { useState } from 'react'
import type { FormEvent } from 'react'
import type { Company, Snapshot } from './lib/model'
import { contractAt } from './lib/model'

export default function TestCompanies({ snapshot, open, action }: { snapshot: Snapshot; open: (company: Company) => void; action: (name: string, data: Record<string, unknown>) => Promise<void> }) {
  const [creating, setCreating] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState('')
  const [requestId, setRequestId] = useState(() => crypto.randomUUID())
  const companies = snapshot.companies.filter(c => c.active && c.is_test)
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); if (busy) return; setBusy(true); setError('')
    try { await action('test_create', { ...Object.fromEntries(new FormData(e.currentTarget)), request_id: requestId }); setCreating(false) }
    catch(e) { setError(e instanceof Error ? e.message : 'Création impossible') } finally { setBusy(false) }
  }
  return <>
    <div className="page-heading"><div><div className="eyebrow">PROSPECTION</div><h1>Entreprises test</h1><p>Vos démonstrations Prime PASS, sans souscription.</p></div><button className="primary" disabled={busy} onClick={() => { setRequestId(crypto.randomUUID()); setCreating(!creating); setError('') }}>Créer une entreprise test</button></div>
    <div className="alert">Ces fiches sont réservées aux démonstrations depuis l’administration. Aucun e-mail ni accès client n’est créé. Les essais sont exclus des ventes et des compteurs VIP.</div>
    {creating && <section className="panel"><h2>Nouvelle démonstration</h2><form onSubmit={submit}><fieldset disabled={busy}><div className="form-grid">
      <label className="field">Entreprise<input name="name" required maxLength={160}/></label>
      <label className="field">Contact<input name="contact_name" maxLength={160}/></label>
      <label className="field">Droits par jour à simuler<input name="daily_rights" type="number" min={1} max={150} step={1} required defaultValue={2}/></label>
      <label className="field">Rendez-vous (facultatif)<input name="test_appointment" maxLength={500}/></label>
    </div><p className="small">Trois utilisateurs fictifs sont ajoutés pour tester les réservations et les annulations. La période de démonstration dure un an.</p><div className="actions"><button type="button" onClick={() => setCreating(false)}>Retour</button><button className="primary" disabled={!navigator.onLine}>{busy ? 'Création…' : 'Créer la fiche test'}</button></div></fieldset></form></section>}
    {error && <div className="alert error" role="alert">{error}</div>}
    <div className="test-company-grid">{companies.map(c => <section className="panel" key={c.id}><span className="badge neutral">TEST</span><h2>{c.name}</h2><p>{c.contact_name}</p>{c.test_appointment && <p className="small">{c.test_appointment}</p>}<p>{contractAt(snapshot,c.id,snapshot.today)?.daily_rights || 0} droits par jour · utilisateurs fictifs</p><button className="primary" onClick={() => open(c)}>Ouvrir la démonstration</button></section>)}</div>
    {!companies.length && <div className="empty">Créez une entreprise test pour préparer votre premier rendez-vous.</div>}
  </>
}
