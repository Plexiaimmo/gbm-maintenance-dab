/** Connexion : ce qui s'affiche quand l'identification échoue, et combien de temps on attend le serveur. */
export const DELAI_CONNEXION_MS = 25_000;

type ErreurAuth = { status?: number; code?: string } | null | undefined;

/** Un refus du serveur (400/401/422, « invalid_credentials ») est un vrai mot de passe faux ;
 *  tout le reste (délai dépassé, réseau coupé ou sans débit, serveur muet) n'a rien à voir avec le mot de passe. */
export function messageConnexion(erreur: ErreurAuth, enLigne: boolean): string {
  if (!enLigne) return 'Pas de réseau : la première connexion demande Internet.';
  const refus = erreur?.code === 'invalid_credentials' || (!!erreur?.status && [400, 401, 422].includes(erreur.status));
  if (refus) return 'E-mail ou mot de passe incorrect.';
  return "Le serveur ne répond pas. Vérifiez qu'Internet fonctionne (ouvrez une page web), puis réessayez. Votre mot de passe n'est pas en cause.";
}

/** Abandonne l'attente après `ms` (la requête, elle, peut encore aboutir : la session arrivera alors toute seule). */
export function avecDelaiMax<T>(p: Promise<T>, ms = DELAI_CONNEXION_MS): Promise<T> {
  return new Promise<T>((ok, ko) => {
    const t = setTimeout(() => ko(new DOMException('Délai dépassé', 'TimeoutError')), ms);
    p.then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); ko(e); });
  });
}
