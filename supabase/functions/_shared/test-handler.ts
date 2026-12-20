import { checkAccess } from './security.ts'
import type { SupabaseClient } from '@supabase/supabase-js'
type ClientFactory = (url: string, key: string, options: { auth: { persistSession: boolean; autoRefreshToken: boolean } }) => SupabaseClient

// Dedicated endpoint: no email, login provisioning or subscription operations.
export function createTestHandler(createClient: ClientFactory, env: (key: string) => string | undefined) {
  const siteUrl = env('SITE_URL') || 'https://primepassentreprise.netlify.app'
  const origins = new Set([siteUrl,'https://deploy-preview-1--primepassentreprise.netlify.app'])
  return async (request: Request) => {
    const origin = request.headers.get('origin')
    const cors = { 'Access-Control-Allow-Origin': origin && origins.has(origin) ? origin : siteUrl, 'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info', 'Access-Control-Allow-Methods': 'POST, OPTIONS', Vary: 'Origin' }
    const json = (body: unknown, status=200) => new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json','Cache-Control':'no-store'}})
    if (origin && !origins.has(origin)) return json({error:'Origine non autorisée'},403)
    if (request.method==='OPTIONS') return new Response(null,{status:204,headers:cors})
    if (request.method!=='POST') return json({error:'Méthode non autorisée'},405)
    const token = request.headers.get('authorization')?.match(/^Bearer (.+)$/)?.[1]
    if (!token) return json({error:'Connexion requise'},401)
    if (Number(request.headers.get('content-length') || 0)>10000) return json({error:'Requête trop volumineuse'},413)
    try {
      const url=env('SUPABASE_URL'),secret=JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default || env('SUPABASE_SERVICE_ROLE_KEY')
      if (!url || !secret) return json({error:'Configuration serveur incomplète'},503)
      const admin=createClient(url,secret,{auth:{persistSession:false,autoRefreshToken:false}})
      const {data:auth,error}=await admin.auth.getUser(token)
      if (error || !auth.user) return json({error:'Session expirée. Reconnectez-vous.'},401)
      const body=await request.text()
      if (body.length>10000) return json({error:'Requête trop volumineuse'},413)
      let input
      try { input=JSON.parse(body) } catch { return json({error:'Requête invalide'},400) }
      if (!input || !['test_create','test_reset','test_snapshot'].includes(input.action) || (input.data && (typeof input.data!=='object' || Array.isArray(input.data)))) return json({error:'Requête invalide'},400)
      const access = await checkAccess(admin, token, auth.user.id)
      if (access.denied) return json({error:'Compte Prime Pass inactif ou non autorisé.'},403)
      if (access.mfaRequired) return json({error:'Double authentification requise pour l’administration.',code:'MFA_REQUIRED'},403)
      if (input.action==='test_snapshot') {
        const snapshot=await admin.rpc('prime_pass_test_snapshot',{p_actor:auth.user.id})
        if(snapshot.error)throw snapshot.error
        return json(snapshot.data)
      }
      const result=await admin.rpc('prime_pass_tests',{p_actor:auth.user.id,p_action:input.action.slice(5),p_data:input.data || {}})
      if (result.error) throw result.error
      return json({...result.data,notice:input.action==='test_create'?'Entreprise test créée. Aucun e-mail envoyé.':'Démonstration remise à zéro. Les réservations et séances test ont été effacées.'})
    } catch(e) {
      const message=e && typeof e==='object' && 'message' in e ? String(e.message) : 'Opération impossible'
      return json({error:/violates|invalid input|null value|out of range/.test(message)?'Vérifiez les champs de l’entreprise test.':message},400)
    }
  }
}
