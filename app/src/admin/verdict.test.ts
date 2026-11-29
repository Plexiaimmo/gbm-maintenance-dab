import { expect, test } from 'vitest';
import { verdictFiche } from './verdict';

const sys = { licences: { antivirus: 'actif', atmeye: 'actif', vynamic_view: 'actif' }, image_systeme: 'sauvegardee', camera: 'ok' };
const base = { fiche: { identification: { numero_serie: 'SN1', modele: 'ProCash 280', liste_juste: true }, systeme: sys, cloture: {}, sans_signature: false },
  dab: { numero_serie: 'SN1', modele: 'ProCash 280' }, signal: { douteux: false, raisons: [] }, reponses: [], items: [] };

test('fiche conforme : rien à vérifier', () => {
  expect(verdictFiche(base as never)).toEqual({ conforme: true, points: [] });
});

test('liste ce qu’il faut regarder avant de valider, dans l’ordre d’importance', () => {
  const v = verdictFiche({ ...base, signal: { douteux: true, raisons: ['Visite de moins de 60 min', 'GPS non comparable (site sans coordonnées)'] },
    fiche: { ...base.fiche, sans_signature: true, identification: { numero_serie: 'SN2', modele: 'ProCash 280', ville: 'Dolisie', plaque_illisible: true },
      systeme: { ...sys, camera: 'panne' } } } as never);
  expect(v).toEqual({ conforme: false, points: ['Visite de moins de 60 min', 'Plaque illisible', 'Caméra : installée mais ne fonctionne pas',
    'N° de série : SN1 → SN2', 'Ville : Dolisie', 'Sans signature du gestionnaire'] });
});
