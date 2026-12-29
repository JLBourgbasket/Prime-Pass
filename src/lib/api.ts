import { supabase } from './supabase'
export async function api(action: string, data: Record<string, unknown> = {}) {
  if (!navigator.onLine) throw new Error('Connexion interrompue. Aucune modification confirmée.')
  const { data: auth } = await supabase!.auth.getSession()
  if (!auth.session) throw new Error('Reconnectez-vous pour continuer.')
  const endpoint = action === 'test_create' || action === 'test_reset' || action === 'test_snapshot' ? 'prime-pass-tests' : 'prime-pass'
  const response = await fetch(`${import.meta.env.VITE_SUPABASE_URL}/functions/v1/${endpoint}`, { cache: 'no-store', method: 'POST', headers: { Authorization: `Bearer ${auth.session.access_token}`, 'Content-Type': 'application/json', apikey: import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY }, body: JSON.stringify({ action, data }) })
  let result
  try { result = await response.json() } catch { throw new Error('Le serveur Prime Pass est indisponible. Réessayez.') }
  if (result.code === 'MFA_REQUIRED') window.dispatchEvent(new Event('prime-mfa-required'))
  if (!response.ok || result.error) throw new Error(result.error || 'Opération impossible')
  if (action === 'snapshot' && result.account?.role === 'prime_admin') return api('test_snapshot')
  return result
}
