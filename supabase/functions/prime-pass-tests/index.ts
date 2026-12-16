import { createClient } from 'npm:@supabase/supabase-js@2.57.4'
import { createTestHandler } from '../_shared/test-handler.ts'
Deno.serve(createTestHandler(createClient,key => Deno.env.get(key)))
