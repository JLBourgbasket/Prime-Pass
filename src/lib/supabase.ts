import { createClient } from '@supabase/supabase-js'
const url = import.meta.env.VITE_SUPABASE_URL
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY
export const supabase = !location.pathname.startsWith('/carte') && url && key && !url.includes('your-project') ? createClient(url, key, {
  global: { fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }) },
}) : null
