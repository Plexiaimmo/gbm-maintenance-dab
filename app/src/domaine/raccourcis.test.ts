import { expect, test } from 'vitest';
import { itemsSansReponse, modulesSansEtat, moduleDuPoint } from './raccourcis';
import { MODULES } from './types';

test('« tout OK » ne touche que les points encore sans réponse', () => {
  const items = [{ id: 'A', module: 'PC' }, { id: 'B', module: 'PC' }, { id: 'C', module: 'Cassettes' }];
  expect(itemsSansReponse(items, [{ item_id: 'A', valeur: 'NOK' }], 'PC')).toEqual(['B']);
  expect(itemsSansReponse(items, [], 'Cassettes')).toEqual(['C']);
});

test('« tous en bon état » ne touche que les modules sans état', () => {
  expect(modulesSansEtat([{ module: 'PC', etat: 'Use' }])).toEqual(MODULES.filter((m) => m !== 'PC'));
});

test('chaque groupe du préventif correspond à un module de la mécanique', () => {
  expect(moduleDuPoint({ module: 'Lecteur carte', libelle: 'Shutter du lecteur' })).toBe('Lecteur de carte');
  expect(moduleDuPoint({ module: 'Panneau frontal', libelle: 'Clavier EPP et touches de fonction' })).toBe('EPP');
  expect(moduleDuPoint({ module: 'Panneau frontal', libelle: 'Écran et vitre de protection' })).toBe('Écran');
  expect(moduleDuPoint({ module: 'Généralités', libelle: 'Serrures et contacts de porte' })).toBe('Portes / serrures');
  expect(moduleDuPoint({ module: 'Généralités', libelle: 'Onduleur (UPS)' })).toBe('Onduleur');
  expect(moduleDuPoint({ module: 'Généralités', libelle: 'Masses et câbles' })).toBeUndefined();
});
