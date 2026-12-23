// Règles de la gestion des utilisateurs (sans accès réseau : testées avec node --test).

export const ROLES = ['admin', 'superviseur', 'technicien', 'magasinier', 'consultant', 'lecture'] as const;
export type Role = typeof ROLES[number];

const MDP_COURT = 'Le mot de passe doit faire au moins 10 caractères.';
/** Refus du cumul consultant + admin ou superviseur, tant que l'application de la tablette ne lit qu'un rôle (plan 4). */
export const CUMUL_CONSULTANT =
  "Consultant ne se cumule pas avec Administrateur ou Superviseur pour l'instant : l'application de la tablette ne lit " +
  "qu'un seul rôle et s'ouvrirait sur le Suivi, sans pouvoir saisir de fiche. Créez un compte séparé si besoin.";

/**
 * Liste de rôles non vide, chacun parmi ROLES, sans le cumul consultant + admin ou superviseur (le rôle principal ne
 * serait plus consultant : la tablette perdrait la saisie des fiches). Renvoie un message d'erreur, ou null.
 */
export function validerRoles(roles: unknown): string | null {
  if (!Array.isArray(roles) || roles.length === 0) return 'Choisissez au moins un rôle.';
  for (const r of roles) {
    if (typeof r !== 'string' || !(ROLES as readonly string[]).includes(r)) return `Rôle inconnu : ${String(r)}.`;
  }
  if (roles.includes('consultant') && (roles.includes('admin') || roles.includes('superviseur'))) return CUMUL_CONSULTANT;
  return null;
}

/** Mot de passe d'au moins 10 caractères. Renvoie un message d'erreur, ou null. */
export function validerMotDePasse(mdp: unknown): string | null {
  return typeof mdp === 'string' && mdp.length >= 10 ? null : MDP_COURT;
}

/** Corps d'une création de compte. Renvoie un message d'erreur, ou null si le corps est valide. */
export function validerCreation(c: { email?: string; nom?: string; roles?: string[]; mot_de_passe?: string }): string | null {
  if (typeof c.nom !== 'string' || !c.nom.trim()) return 'Le nom est obligatoire.';
  if (typeof c.email !== 'string' || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(c.email)) return 'Adresse e-mail invalide.';
  return validerRoles(c.roles) ?? validerMotDePasse(c.mot_de_passe);
}

type Etat = { id: string; roles: string[]; actif: boolean };
const adminActif = (p: { roles: string[]; actif: boolean }) => p.actif && p.roles.includes('admin');

/**
 * Empêche de perdre le dernier admin : `auteur` change `cible` (nouveaux rôles et/ou actif = false).
 * `etat` : tous les profils, tels qu'ils sont avant la modification. Un admin inactif ne compte pas.
 */
export function protegerAdmins(
  etat: Etat[], auteur: string, cible: string, apres: { roles?: string[]; actif?: boolean },
): string | null {
  const avant = etat.find((p) => p.id === cible);
  if (!avant) return null;
  const nouveau = { roles: apres.roles ?? avant.roles, actif: apres.actif ?? avant.actif };
  if (auteur === cible) {
    if (avant.roles.includes('admin') && !nouveau.roles.includes('admin')) return 'Vous ne pouvez pas vous retirer le rôle admin.';
    if (apres.actif === false) return 'Vous ne pouvez pas désactiver votre propre compte.';
  }
  if (adminActif(avant) && !adminActif(nouveau) && !etat.some((p) => p.id !== cible && adminActif(p))) {
    return 'Il doit rester au moins un admin actif.';
  }
  return null;
}

const REFUS_SUPABASE: Record<string, string> = {
  weak_password: 'Mot de passe refusé par Supabase : trop faible pour la règle de mot de passe du projet (Authentication, réglages des mots de passe).',
  same_password: 'Ce mot de passe est déjà celui du compte : recommencez pour en générer un autre.',
  email_address_invalid: 'Adresse e-mail refusée par Supabase.',
  email_address_not_authorized: 'Adresse e-mail refusée par Supabase.',
  validation_failed: 'Données refusées par Supabase : vérifiez l\'adresse e-mail.',
  user_not_found: 'Compte de connexion introuvable dans Supabase.',
  over_request_rate_limit: 'Trop de demandes envoyées à Supabase : réessayez dans une minute.',
};

/** Message français d'un refus de Supabase Auth (statut 4xx), d'après son code. */
export function messageRefusSupabase(code: string | undefined): string {
  if (code && REFUS_SUPABASE[code]) return REFUS_SUPABASE[code];
  return `Supabase a refusé l'opération${code ? ` (code ${code})` : ''}. Rien n'a été fait de plus ; réessayez, et si le refus continue, notez ce code.`;
}
