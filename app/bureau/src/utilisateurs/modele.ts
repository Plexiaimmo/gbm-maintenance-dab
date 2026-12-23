// Gestion des utilisateurs : règles d'affichage et mot de passe provisoire (sans accès réseau).

/** Même liste et même ordre que supabase/functions/gerer-utilisateurs/regles.ts. */
export const ROLES = ['admin', 'superviseur', 'technicien', 'magasinier', 'consultant', 'lecture'] as const;
export type Role = typeof ROLES[number];

const LIBELLES: Record<Role, string> = {
  admin: 'Administrateur', superviseur: 'Superviseur', technicien: 'Technicien',
  magasinier: 'Magasinier', consultant: 'Consultant', lecture: 'Lecture seule',
};
export const libelleRole = (r: Role): string => LIBELLES[r];

const GRACE_JOURS = 7;
const JOUR_MS = 86_400_000;
const jjmm = (d: Date) => `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;

export type Statut = { libelle: string; ton: 'ok' | 'attention' | 'alerte' };

/** Même priorité que role_principal() en base : admin > superviseur > consultant > technicien > magasinier > lecture. */
const PRIORITE = ['admin', 'superviseur', 'consultant', 'technicien', 'magasinier', 'lecture'] as const;
const SAISIE = ['consultant', 'technicien', 'magasinier'];

/**
 * Un compte désactivé garde-t-il 7 jours pour envoyer ce que sa tablette contient ? Oui seulement si son rôle principal
 * est un rôle de saisie (comme role_courant() en base) ; admin, superviseur et lecture perdent l'accès tout de suite.
 */
export function graceApresDesactivation(roles: readonly string[]): boolean {
  const principal = PRIORITE.find((r) => roles.includes(r));
  return !!principal && SAISIE.includes(principal);
}

/** Texte de la confirmation « Désactiver » : 7 jours d'envoi pour les rôles de saisie, accès perdu tout de suite sinon. */
export function texteDesactivation(nom: string, roles: readonly string[], fichesNonValidees: number): string {
  const n = fichesNonValidees;
  const encours = n > 0 ? `${nom} a ${n} fiche${n > 1 ? 's' : ''} non validée${n > 1 ? 's' : ''}.` : `${nom} n'a aucune fiche non validée.`;
  const effet = graceApresDesactivation(roles)
    ? 'Une nouvelle connexion ne donnera plus accès à rien ; la tablette déjà connectée pourra encore envoyer son travail pendant 7 jours.'
    : `${nom} perdra l'accès immédiatement.`;
  return `${encours} Désactiver ce compte ? ${effet}`;
}

export function statutUtilisateur(
  u: { actif: boolean; desactive_le: string | null; revoque_le: string | null; roles?: readonly string[] }, maintenant: Date,
): Statut {
  if (u.actif) return { libelle: 'Actif', ton: 'ok' };
  // « Tablette perdue » coupe les sessions et désactive à la même heure de la base (revoque_le = desactive_le), ou coupe
  // un compte déjà désactivé (revoque_le après desactive_le). revoque_le est gardé à la réactivation : une désactivation
  // ordinaire plus tardive (desactive_le après revoque_le) n'est pas une tablette perdue.
  if (u.revoque_le && (!u.desactive_le || Date.parse(u.revoque_le) >= Date.parse(u.desactive_le))) {
    return { libelle: `Tablette perdue — sessions coupées le ${jjmm(new Date(u.revoque_le))}`, ton: 'alerte' };
  }
  if (u.desactive_le && (!u.roles || graceApresDesactivation(u.roles))) {
    const fin = new Date(new Date(u.desactive_le).getTime() + GRACE_JOURS * JOUR_MS);
    if (maintenant < fin) return { libelle: `Désactivé — envoi possible jusqu'au ${jjmm(fin)}`, ton: 'attention' };
  }
  return { libelle: 'Désactivé', ton: 'alerte' };
}

const LETTRES = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'; // sans I, O, l
const CHIFFRES = '23456789'; // sans 0 et 1
const LONGUEUR = 12;

/** Entier aléatoire dans [0, max[ avec crypto.getRandomValues (rejet pour éviter le biais). */
function entierAleatoire(max: number): number {
  const limite = Math.floor(0x1_0000_0000 / max) * max;
  const t = new Uint32Array(1);
  do crypto.getRandomValues(t); while (t[0] >= limite);
  return t[0] % max;
}

/** Mot de passe provisoire de 12 caractères : au moins une lettre et un chiffre, sans caractère ambigu. Jamais stocké ni journalisé. */
export function genererMotDePasse(entier: (max: number) => number = entierAleatoire): string {
  const tout = LETTRES + CHIFFRES;
  const c = [LETTRES[entier(LETTRES.length)], CHIFFRES[entier(CHIFFRES.length)]];
  while (c.length < LONGUEUR) c.push(tout[entier(tout.length)]);
  for (let i = c.length - 1; i > 0; i--) { const j = entier(i + 1); [c[i], c[j]] = [c[j], c[i]]; }
  return c.join('');
}
