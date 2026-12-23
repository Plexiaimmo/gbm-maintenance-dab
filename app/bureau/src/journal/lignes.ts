// Journal : description en français d'une ligne (sans accès réseau).

type Donnees = Record<string, unknown> | null;
export type LigneJournal = { objet: string; action: string; avant: Donnees; apres: Donnees };

const CLES_TECHNIQUES = new Set(['maj_at', 'recu_at']);

const ACTIONS_ADMIN: Record<string, string> = {
  creer: 'Création du compte',
  desactiver: 'Désactivation',
  reactiver: 'Réactivation',
  mot_de_passe: 'Nouveau mot de passe provisoire',
  tablette_perdue: 'Tablette perdue : sessions coupées',
  supprimer: 'Suppression du compte',
};

const texte = (v: unknown): string => {
  if (v === null || v === undefined) return 'vide';
  if (Array.isArray(v)) return v.map(texte).join(', ');
  if (typeof v === 'object') return JSON.stringify(v);
  return String(v);
};

function decrireAdmin(apres: Donnees): string {
  const action = typeof apres?.action === 'string' ? apres.action : '';
  if (action === 'roles') return `Rôles : ${texte(apres?.roles ?? [])}`;
  return ACTIONS_ADMIN[action] ?? (action || 'Action administrateur');
}

export function decrireLigne(l: LigneJournal): string {
  if (l.objet === 'utilisateur') return decrireAdmin(l.apres);
  if (l.action === 'creation') return 'Création';
  if (l.action === 'suppression') return 'Suppression';
  const avant = l.avant ?? {};
  const apres = l.apres ?? {};
  const cles = [...new Set([...Object.keys(avant), ...Object.keys(apres)])]
    .filter((k) => !CLES_TECHNIQUES.has(k) && texte(avant[k]) !== texte(apres[k]))
    .sort();
  if (cles.length === 0) return 'Aucun changement visible';
  return cles.map((k) => `${k} : ${texte(avant[k])} → ${texte(apres[k])}`).join(' ; ');
}

const CHAMPS_CIBLE: Record<string, string[]> = {
  dab: ['code'], banques: ['code', 'nom'], sites: ['nom'], articles: ['pn'], parametres: ['cle'], checklist_items: ['libelle', 'id'],
};

const valeurNonVide = (d: Donnees, champs: string[]): string | null => {
  for (const c of champs) { const v = d?.[c]; if (v !== null && v !== undefined && v !== '') return String(v); }
  return null;
};

/** Enregistrement visé par la ligne (le « quoi »), lu dans `apres`, ou dans `avant` pour une suppression. */
export function cibleLigne(
  l: { objet: string; cle: string; avant: Donnees; apres: Donnees }, noms: Map<string, string>,
): string {
  const repli = l.cle || '—';
  if (l.objet === 'utilisateur' || l.objet === 'profils') {
    return noms.get(l.cle) ?? valeurNonVide(l.apres, ['nom']) ?? valeurNonVide(l.avant, ['nom']) ?? 'Personne inconnue';
  }
  const champs = CHAMPS_CIBLE[l.objet];
  if (!champs) return repli;
  return valeurNonVide(l.apres, champs) ?? valeurNonVide(l.avant, champs) ?? repli;
}
