// Gestion des utilisateurs : aiguillage des actions de l'admin, sans dépendance réseau
// (les accès à Supabase sont fournis par index.ts ; testé avec node --test et des services factices).
import { messageRefusSupabase, protegerAdmins, validerCreation, validerMotDePasse, validerRoles } from './regles.ts';

export type Profil = {
  id: string; nom: string; roles: string[]; actif: boolean; desactive_le: string | null; revoque_le: string | null;
};
export type Compte = { id: string; email: string | null; derniere_connexion: string | null; banni: boolean };
export type Reponse = { statut: number; corps: unknown };

export interface Services {
  /** Identifiant de l'appelant si son jeton est valide et que la base lui reconnaît le rôle admin (a_role), sinon null. */
  adminAppelant(jwt: string): Promise<string | null>;
  profils(): Promise<Profil[]>;
  comptes(): Promise<Compte[]>;
  compte(id: string): Promise<Compte | null>;
  /** Crée le compte de connexion (adresse confirmée) ; 'existe' si l'adresse est déjà prise. */
  creerCompte(email: string, motDePasse: string): Promise<{ id: string } | 'existe'>;
  /** Supprime le compte de connexion (le profil part avec, par la clé étrangère en cascade). */
  supprimerCompte(id: string): Promise<void>;
  creerProfil(p: { id: string; nom: string; roles: string[]; mdp_provisoire: boolean }): Promise<void>;
  majProfil(id: string, champs: { roles?: string[]; actif?: boolean; revoque_le?: string; mdp_provisoire?: boolean }): Promise<void>;
  definirMotDePasse(id: string, motDePasse: string): Promise<void>;
  /** Interdit toute nouvelle connexion et le rafraîchissement des sessions (la base refuse déjà les sessions ouvertes avant revoque_le). */
  bannir(id: string): Promise<void>;
  debannir(id: string): Promise<void>;
  aSaisiDesDonnees(id: string): Promise<boolean>;
  /** Ligne de journal objet 'utilisateur', action 'admin', par = l'admin appelant. */
  journaliser(par: string, cle: string, apres: Record<string, unknown>): Promise<void>;
}

/** Refus de Supabase Auth (statut 4xx : mot de passe trop faible, adresse refusée…) : réponse 400 en français. */
export class RefusSupabase extends Error {
  statut: number;
  code: string | undefined;
  constructor(statut: number, code: string | undefined) {
    super(`refus de Supabase Auth (${statut}${code ? `, ${code}` : ''})`);
    this.statut = statut;
    this.code = code;
  }
}

/**
 * Erreur rendue par un appel à Supabase ⇒ exception à lever. Un refus d'Auth (4xx) devient un RefusSupabase, que
 * l'admin peut corriger ; 401/403 (clé de service refusée : configuration), 5xx et erreurs de la base restent des
 * pannes (500). Les messages de Supabase ne contiennent jamais le mot de passe envoyé.
 */
export function erreurSupabase(quoi: string, e: { message: string; status?: number; code?: string }): Error {
  const s = e.status;
  if (typeof s === 'number' && s >= 400 && s < 500 && s !== 401 && s !== 403) return new RefusSupabase(s, e.code);
  return new Error(`${quoi} : ${e.message}`);
}

const ok = (corps: unknown = { ok: true }): Reponse => ({ statut: 200, corps });
const refus = (statut: number, erreur: string): Reponse => ({ statut, corps: { erreur } });
const texte = (v: unknown) => (typeof v === 'string' ? v : undefined);
const sansDoublons = (r: string[]) => [...new Set(r)];

export async function traiter(jwt: string, brut: unknown, s: Services): Promise<Reponse> {
  const corps = (brut && typeof brut === 'object' ? brut : {}) as Record<string, unknown>;
  try {
    const auteur = jwt ? await s.adminAppelant(jwt) : null;
    if (!auteur) return refus(403, 'Non autorisé');
    // Ancien corps (création sans action, avec role) : toujours accepté.
    const action = texte(corps.action) ?? 'creer';
    if (action === 'lister') return await lister(s);
    if (action === 'creer') return await creer(s, auteur, corps);
    if (!['roles', 'desactiver', 'reactiver', 'mot_de_passe', 'tablette_perdue', 'supprimer'].includes(action)) {
      return refus(400, `Action inconnue : ${action}.`);
    }
    return await surUnCompte(s, auteur, action, corps);
  } catch (e) {
    // Refus de Supabase Auth (mot de passe trop faible, adresse refusée…) : l'admin peut corriger, message français.
    if (e instanceof RefusSupabase) {
      console.error(`gerer-utilisateurs : ${e.message}`);
      return refus(400, messageRefusSupabase(e.code));
    }
    // Jamais le corps de la requête ni le mot de passe dans les journaux du serveur.
    let message = e instanceof Error ? e.message : String(e);
    const mdp = texte(corps.mot_de_passe);
    if (mdp) message = message.split(mdp).join('***');
    console.error(`gerer-utilisateurs : ${message}`);
    return refus(500, 'Erreur du serveur, réessayez.');
  }
}

async function lister(s: Services): Promise<Reponse> {
  const [profils, comptes] = await Promise.all([s.profils(), s.comptes()]);
  const parId = new Map(comptes.map((c) => [c.id, c]));
  const tries = profils.sort((x, y) => x.nom.localeCompare(y.nom, 'fr'));
  // Une panne ponctuelle ne doit pas faire perdre la liste : par défaut « a des données » (Supprimer masqué ; le serveur revérifie à la suppression).
  const donnees = await Promise.all(tries.map((p) => s.aSaisiDesDonnees(p.id).catch(() => true)));
  const utilisateurs = tries.map((p, i) => ({
    id: p.id, nom: p.nom, email: parId.get(p.id)?.email ?? null, roles: p.roles, actif: p.actif,
    desactive_le: p.desactive_le, revoque_le: p.revoque_le, derniere_connexion: parId.get(p.id)?.derniere_connexion ?? null,
    a_des_donnees: donnees[i],
  }));
  return ok({ utilisateurs });
}

async function creer(s: Services, auteur: string, corps: Record<string, unknown>): Promise<Reponse> {
  const roles = Array.isArray(corps.roles) ? corps.roles : texte(corps.role) !== undefined ? [corps.role] : undefined;
  const email = texte(corps.email)?.trim().toLowerCase();
  const c = { nom: texte(corps.nom), email, roles: roles as string[] | undefined, mot_de_passe: texte(corps.mot_de_passe) };
  const erreur = validerCreation(c);
  if (erreur) return refus(400, erreur);
  const nom = c.nom!.trim();
  const r = sansDoublons(c.roles!);
  const cree = await s.creerCompte(email!, c.mot_de_passe!);
  if (cree === 'existe') return refus(409, 'Cette adresse e-mail est déjà utilisée.');
  try {
    await s.creerProfil({ id: cree.id, nom, roles: r, mdp_provisoire: true });
  } catch (e) {
    await s.supprimerCompte(cree.id);
    throw e;
  }
  await s.journaliser(auteur, cree.id, { action: 'creer', nom, email, roles: r });
  return ok({ id: cree.id });
}

async function surUnCompte(s: Services, auteur: string, action: string, corps: Record<string, unknown>): Promise<Reponse> {
  const id = texte(corps.id);
  if (!id) return refus(400, 'Identifiant manquant.');
  if (action === 'roles') {
    const e = validerRoles(corps.roles);
    if (e) return refus(400, e);
  }
  if (action === 'mot_de_passe') {
    const e = validerMotDePasse(corps.mot_de_passe);
    if (e) return refus(400, e);
  }
  const profils = await s.profils();
  const cible = profils.find((p) => p.id === id);
  if (!cible) return refus(404, 'Utilisateur introuvable.');
  const etat = profils.map((p) => ({ id: p.id, roles: p.roles, actif: p.actif }));
  // Gestes qui retirent le pouvoir admin : jamais sur soi-même, jamais le dernier admin actif.
  const proteger = (apres: { roles?: string[]; actif?: boolean }) => protegerAdmins(etat, auteur, id, apres);

  switch (action) {
    case 'roles': {
      const roles = sansDoublons(corps.roles as string[]);
      const e = proteger({ roles });
      if (e) return refus(400, e);
      await s.majProfil(id, { roles });
      await s.journaliser(auteur, id, { action, roles });
      return ok();
    }
    case 'desactiver': {
      const e = proteger({ actif: false });
      if (e) return refus(400, e);
      await s.majProfil(id, { actif: false });
      await s.journaliser(auteur, id, { action });
      return ok();
    }
    case 'reactiver': {
      // revoque_le est gardé : les sessions ouvertes avant la coupure restent refusées par la base (même rafraîchies
      // après la levée de l'interdiction) ; une nouvelle connexion ouvre une session postérieure, acceptée.
      await s.majProfil(id, { actif: true });
      if ((await s.compte(id))?.banni) await s.debannir(id);
      await s.journaliser(auteur, id, { action });
      return ok();
    }
    case 'mot_de_passe': {
      await s.definirMotDePasse(id, corps.mot_de_passe as string);
      await s.majProfil(id, { mdp_provisoire: true });
      await s.journaliser(auteur, id, { action });
      return ok();
    }
    case 'tablette_perdue': {
      if (id === auteur) return refus(400, 'Vous ne pouvez pas couper vos propres sessions : demandez-le à un autre admin.');
      const e = proteger({ actif: false });
      if (e) return refus(400, e);
      // Bannir d'abord : si la datation échoue ensuite, plus aucun jeton neuf ne peut être obtenu.
      await s.bannir(id);
      // Signal de coupure : la base remplace cette heure par la sienne (déclencheur de 0020).
      const revoque_le = new Date().toISOString();
      await s.majProfil(id, { actif: false, revoque_le });
      await s.journaliser(auteur, id, { action, revoque_le });
      return ok();
    }
    default: { // supprimer
      if (id === auteur) return refus(400, 'Vous ne pouvez pas supprimer votre propre compte.');
      const e = proteger({ actif: false });
      if (e) return refus(400, e);
      if (await s.aSaisiDesDonnees(id)) return refus(400, 'Cette personne a déjà saisi des données : désactivez-la.');
      await s.supprimerCompte(id);
      await s.journaliser(auteur, id, { action: 'supprimer', nom: cible.nom });
      return ok();
    }
  }
}
