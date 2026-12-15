import { expect, test } from 'vitest';
import { ficheAOuvrir } from './ouverture';

const f = (id: string, statut: string, arrivee_at: string, extra: object = {}) =>
  ({ id, dab_id: 'd1', consultant_id: 'c1', statut, arrivee_at, identification: {}, ...extra }) as never;

test('un DAB déjà validé s’ouvre (lecture seule) au lieu de repartir sur une nouvelle arrivée', () => {
  expect(ficheAOuvrir([f('v', 'validee', '2026-12-08T10:00:00Z')], 'c1')?.id).toBe('v');
});
test('la fiche la plus récente l’emporte : un brouillon récent passe avant une validée plus ancienne', () => {
  expect(ficheAOuvrir([f('v', 'validee', '2026-12-08T10:00:00Z'), f('b', 'brouillon', '2026-12-15T10:00:00Z')], 'c1')?.id).toBe('b');
});
test('terminée et à reprendre s’ouvrent aussi ; la fiche d’un autre consultant et les fiches abandonnées jamais', () => {
  expect(ficheAOuvrir([f('t', 'terminee', '2026-12-08T10:00:00Z')], 'c1')?.id).toBe('t');
  expect(ficheAOuvrir([f('r', 'renvoyee', '2026-12-08T10:00:00Z')], 'c1')?.id).toBe('r');
  expect(ficheAOuvrir([f('x', 'brouillon', '2026-12-08T10:00:00Z', { consultant_id: 'c2' })], 'c1')).toBeUndefined();
  expect(ficheAOuvrir([f('a', 'terminee', '2026-12-08T10:00:00Z', { identification: { visite_impossible: 'Fiche ouverte par erreur (mauvais DAB)' } })], 'c1')).toBeUndefined();
});
