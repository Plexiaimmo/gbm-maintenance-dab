import type { Systeme } from './types';

/** Logiciels sous licence à contrôler sur chaque DAB. */
export const LOGICIELS_LICENCE = [
  { cle: 'antivirus', nom: 'Antivirus', aide: 'protection du PC du DAB' },
  { cle: 'atmeye', nom: 'ATMeye', aide: 'prise d’image à chaque transaction' },
  { cle: 'vynamic_view', nom: 'Vynamic View', aide: 'supervision du DAB' },
] as const;

export const ETATS_LICENCE: [string, string][] = [
  ['actif', 'Licence active'], ['inactive', 'Licence expirée'], ['absent', 'Non installé'], ['inconnu', 'Non vérifiable'],
];
export const ETATS_IMAGE: [string, string][] = [
  ['sauvegardee', 'Sauvegardée'], ['absente', 'Aucune image'], ['inconnu', 'Non vérifiable'],
];
export const ETATS_CAMERA: [string, string][] = [
  ['ok', 'Fonctionne'], ['panne', 'En panne'], ['absente', 'Absente'], ['inconnu', 'Non vérifiable'],
];
export const ANTIVIRUS = ['McAfee', 'Symantec', 'Trend Micro', 'Kaspersky', 'Windows Defender'];

/** Ton de couleur d'une réponse : vert si tout va bien, ambre si non vérifié, rouge sinon. */
export const tonSecurite = (v: string) => (['actif', 'sauvegardee', 'ok'].includes(v) ? 'ok' : v === 'inconnu' ? 'attention' : 'nok');

const PROBLEMES: Record<string, string> = { inactive: 'licence expirée ou inactive', absent: 'non installé', inconnu: 'non vérifié' };

/** Ce qui ne va pas côté logiciels, image système et caméra, en clair pour l'administrateur. */
export function alertesSecurite(sy: Systeme): string[] {
  const a: string[] = [];
  if (!sy.acces_impossible) {
    for (const l of LOGICIELS_LICENCE) {
      const v = sy.licences?.[l.cle];
      if (v && v !== 'actif') a.push(`${l.nom}${l.cle === 'antivirus' && sy.antivirus_nom ? ` (${sy.antivirus_nom})` : ''} : ${PROBLEMES[v] ?? v}`);
    }
    if (sy.image_systeme === 'absente') a.push('Image système : aucune sauvegarde');
    if (sy.image_systeme === 'inconnu') a.push('Image système : non vérifiée');
  }
  if (sy.camera === 'panne') a.push('Caméra : installée mais ne fonctionne pas');
  if (sy.camera === 'absente') a.push('Caméra : absente');
  if (sy.camera === 'inconnu') a.push('Caméra : non vérifiée');
  return a;
}
