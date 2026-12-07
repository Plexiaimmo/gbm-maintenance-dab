import { expect, test, vi } from 'vitest';
import { avecDelaiMax, messageConnexion } from './connexion';

test('mot de passe refusé par le serveur : message « incorrect »', () => {
  expect(messageConnexion({ status: 400, code: 'invalid_credentials' }, true)).toBe('E-mail ou mot de passe incorrect.');
});

test("serveur muet ou réseau sans débit (pas de statut) : jamais « mot de passe incorrect »", () => {
  const m = messageConnexion({ status: 0 }, true);
  expect(m).toContain('Le serveur ne répond pas');
  expect(m).not.toContain('incorrect');
  expect(messageConnexion(new DOMException("x", "TimeoutError") as never, true)).toContain('Le serveur ne répond pas');
});

test('pas de réseau : message dédié', () => {
  expect(messageConnexion({ status: 0 }, false)).toContain('Pas de réseau');
});

test('attente plafonnée : une réponse qui ne vient pas est abandonnée', async () => {
  vi.useFakeTimers();
  const p = avecDelaiMax(new Promise(() => undefined), 1000);
  const verdict = expect(p).rejects.toMatchObject({ name: 'TimeoutError' });
  await vi.advanceTimersByTimeAsync(1000);
  await verdict;
  vi.useRealTimers();
});

test('une réponse à temps passe telle quelle', async () => {
  await expect(avecDelaiMax(Promise.resolve(7), 1000)).resolves.toBe(7);
});
