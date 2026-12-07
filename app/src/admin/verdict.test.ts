import { describe, expect, it, test } from 'vitest';
import { envoiIncomplet, verdictFiche } from './verdict';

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

describe('envoi incomplet : l’admin ne valide pas une fiche dont tout n’est pas arrivé', () => {
  const items = [{ id: 'A', libelle: 'Point A', module: 'PC', ordre: 1, obligatoire: true, photo_requise: false, commentaire_requis: false, modele: 'Tous', actif: true },
    { id: 'Z', libelle: 'Retiré', module: 'PC', ordre: 2, obligatoire: true, photo_requise: false, commentaire_requis: false, modele: 'Tous', actif: false }];
  const fiche = { statut: 'terminee', identification: { numero_serie: 'SN1', modele: 'ProCash 280', liste_juste: true },
    systeme: { version_windows: '10', logiciel: 'ProTopas', logiciel_version: '5.2', heure_correcte: true, espace_disque_go: '40', test_interne: 'Tous OK',
      antiskimming: false, licences: { antivirus: 'actif', atmeye: 'actif', vynamic_view: 'actif' }, image_systeme: 'sauvegardee', camera: 'ok' },
    cloture: { gestionnaire_nom: 'M. X' } };
  const modules = ['Lecteur de carte', 'EPP', 'Écran', 'Distributeur', 'Cassettes', 'Imprimantes', 'PC', 'Portes / serrures', 'Onduleur'];
  const complet = { fiche, reponses: [{ item_id: 'A', valeur: 'OK', commentaire: null }], etats: modules.map((m) => ({ module: m, etat: 'Bon' })), pieces: [],
    photos: ['plaque', 'journal', 'ticket', 'signature'].map((cible) => ({ cible })), items };

  it('rien ne manque quand tout est arrivé (les points désactivés depuis ne comptent pas)', () => {
    expect(envoiIncomplet(complet as never)).toEqual([]);
  });
  it('signature et photo du ticket pas encore arrivées : la fiche est signalée incomplète', () => {
    const r = envoiIncomplet({ ...complet, photos: [{ cible: 'plaque' }, { cible: 'journal' }] } as never);
    expect(r).toEqual(['Photo du ticket test', 'Signature du gestionnaire']);
  });
});
