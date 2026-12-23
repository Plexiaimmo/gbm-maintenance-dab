import { expect, test } from 'vitest';
import { dabsNonReleves } from './doublons';

const dabs = [
  { id: 'n3', code: 'DAB_N3_PROXIMA', site_id: 'prox' }, { id: 'n4', code: 'DAB_N4_PROXIMA', site_id: 'prox' },
  { id: 'a1', code: 'GAB N1_AGCO_BRZ', site_id: 'prox' }, { id: 'a2', code: 'GAB N2_AGCO_BRZ', site_id: 'prox' },
  { id: 'z', code: 'AUTRE', site_id: 'ailleurs' },
];

test('DAB de la même agence qui n’ont encore aucune fiche : proposés avant d’en créer un nouveau', () => {
  const fiches = [{ dab_id: 'n3', statut: 'terminee' }, { dab_id: 'n4', statut: 'brouillon' }];
  expect(dabsNonReleves('prox', dabs, fiches).map((d) => d.code)).toEqual(['GAB N1_AGCO_BRZ', 'GAB N2_AGCO_BRZ']);
});

test('agence saisie à la main (pas dans la liste) : rien à proposer', () => {
  expect(dabsNonReleves(null, dabs, [])).toEqual([]);
});

test('une fiche abandonnée par erreur ne compte pas comme un relevé', () => {
  const fiches = [{ dab_id: 'a1', statut: 'terminee', identification: { visite_impossible: 'Fiche ouverte par erreur (mauvais DAB)' } }];
  expect(dabsNonReleves('prox', dabs, fiches).map((d) => d.id)).toEqual(['n3', 'n4', 'a1', 'a2']);
});
