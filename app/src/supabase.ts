import { createClient } from '@supabase/supabase-js';
import { fetchAvecDelai } from './lib/delai';

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL as string,
  import.meta.env.VITE_SUPABASE_ANON_KEY as string,
  { auth: { persistSession: true, autoRefreshToken: true }, global: { fetch: fetchAvecDelai() } },
);
