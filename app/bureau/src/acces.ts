export const ONGLETS_EXPLOITATION = ['appels', 'fiches', 'preventif', 'stock', 'indicateurs', 'referentiel'] as const;
export type OngletBureau = (typeof ONGLETS_EXPLOITATION)[number] | 'suivi' | 'synthese' | 'utilisateurs' | 'journal';

const a = (roles: string[], ...voulus: string[]) => voulus.some((r) => roles.includes(r));

/** Vrai si au moins un rôle ouvre le Bureau. */
export function accesBureau(roles: string[]): boolean {
  return a(roles, 'admin', 'superviseur', 'lecture', 'magasinier');
}

/** Onglets visibles selon les rôles (cumulés). */
export function ongletsBureau(roles: string[]): OngletBureau[] {
  const pilotage = a(roles, 'admin', 'superviseur', 'lecture'), admin = roles.includes('admin');
  return [
    ...(pilotage ? ['appels', 'fiches', 'preventif'] as const : []),
    ...(pilotage || roles.includes('magasinier') ? ['stock'] as const : []),
    ...(pilotage ? ['indicateurs', 'suivi', 'synthese'] as const : []),
    ...(admin ? ['referentiel', 'utilisateurs', 'journal'] as const : []),
  ];
}

/** Le profil n'est relu que si l'utilisateur change (connexion, autre compte) ; jeton renouvelé ou retour sur l'onglet : non. */
export function profilARecharger(idCharge: string | null, idSession: string | null): boolean {
  return !!idSession && idSession !== idCharge;
}
