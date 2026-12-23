export type ResultatValidation = { appliquees: string[]; non_appliquees: string[] };

const NOMS: Record<string, string> = { code_banque: 'code de la banque', banque: 'banque', agence: 'agence', ville: 'ville',
  banque_creee: 'nouvelle banque ajoutée à la base' };

const PREVUS: [string, string, string?][] = [['N° de série', 'n° de série'], ['Modèle', 'modèle'], ['Marque', 'marque'], ['Position GPS', 'position GPS du site'],
  ['Ville', 'ville', 'ville'], ['Code affiché', 'code de la banque', 'code_banque'], ['Banque', 'banque', 'banque'], ['Agence', 'agence', 'agence']];

/** Ce que la validation a changé sur le DAB, et ce qu'il reste à faire à la main.
 *  `prevus` : les changements annoncés avant validation ; n° de série, modèle, marque et GPS ne sont pas listés par le serveur. */
export function resumerValidation(r: ResultatValidation | null | undefined, prevus: string[] = []): { appliquees: string; nonAppliquees: string[] } {
  if (!r) return { appliquees: '', nonAppliquees: [] };
  const noms: string[] = [];
  const vus = new Set<string>();
  for (const ligne of prevus) {
    const p = PREVUS.find(([debut]) => ligne.startsWith(debut));
    if (!p) continue;
    const [, nom, cle] = p;
    if (cle && !r.appliquees.includes(cle)) continue; // le serveur ne l'a pas appliqué : on ne l'annonce pas
    if (cle) vus.add(cle);
    if (!noms.includes(nom)) noms.push(nom);
  }
  for (const a of r.appliquees) if (!vus.has(a) && !noms.includes(NOMS[a] ?? a)) noms.push(NOMS[a] ?? a);
  return {
    appliquees: noms.length ? `Appliqué au DAB : ${noms.join(', ')}.` : 'Aucune correction à appliquer au DAB.',
    nonAppliquees: r.non_appliquees,
  };
}
