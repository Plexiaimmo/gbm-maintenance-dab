import { supabase } from '../../../src/supabase';

const MSG_RESEAU = 'Impossible de joindre le serveur. Vérifiez la connexion et réessayez.';

/** Appelle la fonction gerer-utilisateurs ; lève une Error portant le message `erreur` du serveur (déjà en français). */
export async function gestion<T>(corps: { action: string } & Record<string, unknown>): Promise<T> {
  let res;
  try {
    res = await supabase.functions.invoke('gerer-utilisateurs', { body: corps });
  } catch {
    throw new Error(MSG_RESEAU);
  }
  if (res.error) {
    const contexte = (res.error as { context?: unknown }).context;
    const erreur = contexte instanceof Response
      ? await contexte.json().then((j: { erreur?: unknown }) => (typeof j.erreur === 'string' ? j.erreur : ''), () => '')
      : '';
    throw new Error(erreur || MSG_RESEAU);
  }
  return res.data as T;
}

export type EnCours = { fiches: number; appels: number; pieces: number };
/** Travail en cours de la personne : fiches non validées, appels ouverts, pièces à son nom (admin seulement). */
export async function enCours(id: string): Promise<EnCours> {
  const { data, error } = await supabase.rpc('en_cours_utilisateur', { p_id: id });
  if (error) throw new Error(MSG_RESEAU);
  const r = (Array.isArray(data) ? data[0] : data) as { fiches_non_validees?: number; appels_ouverts?: number; pieces?: number } | null;
  return { fiches: r?.fiches_non_validees ?? 0, appels: r?.appels_ouverts ?? 0, pieces: r?.pieces ?? 0 };
}

export const messageErreur = (e: unknown): string => (e instanceof Error && e.message ? e.message : MSG_RESEAU);
