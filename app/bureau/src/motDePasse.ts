// Changement du mot de passe provisoire : messages en français (jamais le texte anglais de Supabase).

type ErreurAuth = { code?: string; status?: number; name?: string; message?: string } | null | undefined;

const MSG_GENERIQUE = "Le mot de passe n'a pas pu être enregistré. Réessayez ; si cela continue, prévenez un administrateur.";
const MSG_SESSION = 'Votre session a expiré : déconnectez-vous puis reconnectez-vous.';
const PAR_CODE: Record<string, string> = {
  same_password: 'Ce mot de passe est celui que vous avez déjà : choisissez-en un nouveau.',
  weak_password: 'Mot de passe refusé : trop faible. Allongez-le et mélangez lettres, chiffres et symboles.',
  reauthentication_needed: 'Pour changer de mot de passe, reconnectez-vous (bouton « Se déconnecter », puis connexion), puis recommencez.',
  session_not_found: MSG_SESSION,
  session_expired: MSG_SESSION,
  bad_jwt: MSG_SESSION,
};

/** Le nouveau mot de passe est enregistré, mais pas encore la fin du mot de passe provisoire (mdp_change). */
export const MSG_MDP_CONFIRMATION =
  "Votre nouveau mot de passe est enregistré, mais la confirmation n'a pas abouti : appuyez de nouveau sur « Enregistrer ».";

/** Message français pour une erreur de supabase.auth.updateUser, d'après error.code (puis le nom et le statut). */
export function messageMotDePasse(e: ErreurAuth): string {
  if (e?.code && PAR_CODE[e.code]) return PAR_CODE[e.code];
  if (e?.name === 'AuthSessionMissingError') return MSG_SESSION;
  if (e && (e.name === 'AuthRetryableFetchError' || e.status === 0 || (e.status ?? 0) >= 500)) {
    return "Le serveur ne répond pas. Vérifiez qu'Internet fonctionne, puis réessayez.";
  }
  return MSG_GENERIQUE;
}
