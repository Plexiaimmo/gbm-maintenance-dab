import { expect, test } from 'vitest';
import { banqueEtAgence } from './banqueDab';

const sites = [{ id: 's1', nom: 'Proxima', banque_id: 'b1' }];
const banques = [{ id: 'b1', code: 'BGFI' }];

test('un DAB rattaché à une agence prend la banque et l’agence de la base', () => {
  expect(banqueEtAgence({ site_id: 's1', agence_saisie: 'BGFI — Autre' }, sites, banques)).toEqual({ banque: 'BGFI', agence: 'Proxima' });
});
test('un DAB créé sur place sans agence connue prend la banque et l’agence saisies (pas de logo « ? »)', () => {
  expect(banqueEtAgence({ site_id: null, agence_saisie: 'BGFI — Vega' }, sites, banques)).toEqual({ banque: 'BGFI', agence: 'Vega' });
});
test('sans agence ni saisie : rien', () => {
  expect(banqueEtAgence({ site_id: null, agence_saisie: null }, sites, banques)).toEqual({ banque: '', agence: '' });
});
