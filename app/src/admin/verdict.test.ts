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
    dab: { ...base.dab, ville: 'Brazzaville' },
    fiche: { ...base.fiche, sans_signature: true, identification: { numero_serie: 'SN2', modele: 'ProCash 280', ville: 'Dolisie', plaque_illisible: true },
      systeme: { ...sys, camera: 'panne' } } } as never);
  expect(v).toEqual({ conforme: false, points: ['Visite de moins de 60 min', 'Plaque illisible', 'Caméra : installée mais ne fonctionne pas',
    'N° de série : SN1 → SN2', 'Ville : Brazzaville → Dolisie', 'Sans signature du gestionnaire'] });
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

test('verdict : une base vide complétée ou une valeur identique n’est pas un point à vérifier', () => {
  const v = verdictFiche({ ...base, dab: { numero_serie: null, modele: 'Marque à vérifier sur place', ville: 'Brazzaville', sites: { nom: 'Zando market', banques: { code: 'BGFI' } } },
    fiche: { ...base.fiche, identification: { numero_serie: 'SN9', modele: 'ProCash 280', ville: 'brazzaville', agence: 'Zando Market', banque: 'BGFI' } } } as never);
  expect(v).toEqual({ conforme: true, points: [] });
});

test('doublon de n° de série : en tête du verdict, et la mise à jour de la base est interdite', () => {
  const v = verdictFiche({ ...base, doublon: 'BGFI-BZV-AEROPORT' } as never);
  expect(v).toEqual({ conforme: false, doublon: 'BGFI-BZV-AEROPORT',
    points: ['Même n° de série que BGFI-BZV-AEROPORT : doublon probable. Validez sans toucher au DAB tant que ce n’est pas tranché.'] });
});

test('un modèle précisé sur le terrain (ProCash → ProCash 280) complète la base, ce n’est pas une contradiction', () => {
  expect(verdictFiche({ ...base, dab: { ...base.dab, modele: 'ProCash' } } as never)).toEqual({ conforme: true, points: [] });
});

test('code affiché, marque ou agence relevés là où la base est vide : un complément, pas un point à vérifier', () => {
  expect(verdictFiche({ ...base, fiche: { ...base.fiche, identification: { ...base.fiche.identification, code_affiche: 'BGFI-ZANDO-01', marque: 'Wincor' } } } as never))
    .toEqual({ conforme: true, points: [] });
});

test('« GPS absent » est une information : il n’apparaît pas comme point à trancher d’une visite douteuse', () => {
  const v = verdictFiche({ ...base, signal: { douteux: true, raisons: ['Photo prise hors de la visite', 'GPS absent'] } } as never);
  expect(v.points).toEqual(['Photo prise hors de la visite']);
});
