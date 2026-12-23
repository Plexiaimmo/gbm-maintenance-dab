// Client Supabase du Bureau. Il a sa propre clé de session (storageKey), distincte de celle du Terrain, alors que les
// deux applications partagent la même adresse (github.io) et donc le même stockage du navigateur : une connexion ou
// une déconnexion dans le Bureau ne touche jamais la session de la tablette (Terrain).
// vite.bureau.config.ts redirige ici tout import du client du Terrain (src/supabase.ts), direct (../../src/supabase)
// ou indirect (écrans du Terrain repris dans le Bureau) : le Bureau n'a qu'un seul client, celui-ci.
import { createClient } from '@supabase/supabase-js';
import { fetchAvecDelai } from '../../src/lib/delai';

export const CLE_SESSION_BUREAU = 'gbm-bureau-session';

export const supabase = createClient(
  import.meta.env.VITE_SUPABASE_URL as string,
  import.meta.env.VITE_SUPABASE_ANON_KEY as string,
  { auth: { persistSession: true, autoRefreshToken: true, storageKey: CLE_SESSION_BUREAU }, global: { fetch: fetchAvecDelai() } },
);
