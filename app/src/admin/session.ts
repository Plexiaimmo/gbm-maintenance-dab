import { supabase } from '../supabase';

export const SESSION_EXPIREE = 'Votre session a expiré : touchez « Déconnexion » puis reconnectez-vous.';

/** Les écrans du bureau lisent la base avec la session : sans elle, le serveur renvoie des listes vides
 *  (« 0 / 0 DAB ») au lieu d'une erreur. On l'exige donc avant toute lecture. */
export async function exigerSession(): Promise<void> {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error(SESSION_EXPIREE);
}
