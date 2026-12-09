import { describe, expect, it } from 'vitest';
import { changementsBase, doublonSerie, ligneSysteme, preventifAffiche } from './detail';

describe('préventif compact', () => {
  const items = [{ id: 'A', libelle: 'Nettoyer' }, { id: 'B', libelle: 'Graisser' }, { id: 'C', libelle: 'Tester' }, { id: 'D', libelle: 'Jamais répondu' }];
  const reponses = [{ item_id: 'A', valeur: 'OK' }, { item_id: 'B', valeur: 'NOK', commentaire: 'grippé' }, { item_id: 'C', valeur: 'OK', commentaire: 'à surveiller' }];
  it('par défaut : seulement ce qui n’est pas OK sans remarque ; le reste est compté', () => {
    const p = preventifAffiche(items, reponses, false);
    expect(p.lignes.map((l) => l.item.id)).toEqual(['B', 'C']);
    expect(p.masques).toBe(1);
  });
  it('tout voir : tous les points répondus', () => {
    expect(preventifAffiche(items, reponses, true).lignes.map((l) => l.item.id)).toEqual(['A', 'B', 'C']);
  });
  it('un point OK avec une photo reste visible', () => {
    expect(preventifAffiche(items, reponses, false, new Set(['item:A'])).lignes.map((l) => l.item.id)).toEqual(['A', 'B', 'C']);
  });
});

describe('ligne système', () => {
  it('ne répète pas « Windows » quand la version le contient déjà', () => {
    expect(ligneSysteme({ version_windows: 'Windows 10', logiciel: 'ProCash', logiciel_version: '3.1', heure_correcte: true, espace_disque_go: '12', antiskimming: false }))
      .toBe('Windows 10 · ProCash 3.1 · heure correcte · 12 Go libres · anti-skimming : non');
    expect(ligneSysteme({ version_windows: '7', heure_correcte: false })).toBe('Windows 7 · heure INCORRECTE');
  });
  it('accès impossible : on le dit au lieu d’une ligne vide', () => {
    expect(ligneSysteme({ acces_impossible: true, motif_acces: 'pas de clé' })).toBe('Système non relevé : pas de clé');
  });
});

describe('doublon de n° de série vu depuis une fiche', () => {
  const dabs = [{ id: 'd1', code: 'A', numero_serie: '53100 11723' }, { id: 'd2', code: 'B', numero_serie: null }, { id: 'd3', code: 'C', numero_serie: null }];
  it('même n° qu’un autre DAB de la base (espaces et casse ignorés)', () => {
    expect(doublonSerie('5310011723', 'd2', dabs, [])).toBe('A');
  });
  it('même n° relevé sur la fiche d’un autre DAB', () => {
    expect(doublonSerie('x9', 'd2', dabs, [{ dab_id: 'd3', statut: 'terminee', identification: { numero_serie: 'X9' } }])).toBe('C');
  });
  it('son propre DAB, une fiche abandonnée ou un n° vide ne comptent pas', () => {
    expect(doublonSerie('5310011723', 'd1', dabs, [])).toBeUndefined();
    expect(doublonSerie('x9', 'd2', dabs, [{ dab_id: 'd3', statut: 'brouillon', identification: { numero_serie: 'X9', visite_impossible: true } }])).toBeUndefined();
    expect(doublonSerie('', 'd2', dabs, [])).toBeUndefined();
  });
});

describe('ce que « Valider et mettre à jour le DAB » écrira réellement', () => {
  const dab = { numero_serie: '5310011723', modele: 'ProCash', marque: 'Wincor', ville: 'Brazzaville', code_banque: null, sites: { nom: 'Zando', lat: null, banques: { code: 'BGFI' } } };
  it('annonce chaque valeur qui change, avec l’avant et l’après', () => {
    const f = { identification: { numero_serie: '53100 a2', modele: 'ProCash 280', marque: 'Wincor', ville: 'brazzaville', agence: 'Zando Market' },
      arrivee_lat: -4.2, arrivee_lng: 15.2, arrivee_precision: 12 };
    expect(changementsBase(f, dab)).toEqual(['N° de série : 5310011723 → 53100A2', 'Modèle : ProCash → ProCash 280', 'Agence : Zando → Zando Market',
      'Position GPS du site (absente de la base)']);
  });
  it('rien quand le relevé confirme la base ; GPS imprécis ou déjà connu : pas écrit', () => {
    expect(changementsBase({ identification: { numero_serie: '5310011723', modele: 'procash' }, arrivee_lat: -4.2, arrivee_precision: 120 }, dab)).toEqual([]);
  });
});

describe('position GPS de la fiche, lue par l’administrateur', () => {
  it('captée à l’arrivée, captée pendant la visite, ou absente', async () => {
    const { lignePosition } = await import('./detail');
    const arr = '2026-12-09T10:00:00Z';
    expect(lignePosition({ arrivee_at: arr, arrivee_lat: -4.25509, arrivee_lng: 15.27437, arrivee_precision: 20.4, arrivee_gps_at: '2026-12-09T10:00:02Z' }))
      .toBe('-4.25509, 15.27437 (±20 m)');
    expect(lignePosition({ arrivee_at: arr, arrivee_lat: -4.25509, arrivee_lng: 15.27437, arrivee_precision: 35, arrivee_gps_at: '2026-12-09T10:14:30Z' }))
      .toBe('-4.25509, 15.27437 (±35 m), captée 14 min après l’arrivée');
    expect(lignePosition({ arrivee_at: arr, arrivee_lat: null, gps_motif: 'indisponible' })).toBe('Non captée pendant la visite (GPS indisponible)');
    expect(lignePosition({ arrivee_at: arr, arrivee_lat: null, gps_motif: 'refuse' })).toBe('Non captée (GPS refusé sur la tablette)');
  });
});
