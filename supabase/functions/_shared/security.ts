import type { SupabaseClient } from '@supabase/supabase-js'

// A server-only RPC resolves the active application role. JWT claims are verified
// by Supabase Auth; caller data and user_metadata never authorize an operation.
export async function checkAccess(admin: SupabaseClient, token: string, actor: string) {
  const role = await admin.rpc('prime_pass_security_role', { p_actor: actor })
  if (role.error) throw role.error
  if (!['prime_admin', 'company'].includes(role.data)) return { denied: true, mfaRequired: false }
  if (role.data !== 'prime_admin') return { denied: false, mfaRequired: false }
  const claims = await admin.auth.getClaims(token)
  if (claims.error || !claims.data || claims.data.claims.sub !== actor) throw new Error('Session non vérifiable. Reconnectez-vous.')
  return { denied: false, mfaRequired: claims.data.claims.aal !== 'aal2' }
}
