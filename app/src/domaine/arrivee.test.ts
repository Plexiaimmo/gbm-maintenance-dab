import { afterEach, expect, test, vi } from 'vitest';
import { enregistrerArrivee } from './arrivee';

const maintenant = () => new Date('2026-12-01T08:00:00Z');

test('position obtenue', async () => {
  const pos = async () => ({ coords: { latitude: -4.26, longitude: 15.24, accuracy: 12 }, timestamp: Date.parse('2026-12-01T07:59:58Z') }) as GeolocationPosition;
  const a = await enregistrerArrivee(pos, maintenant);
  expect(a).toEqual({ at: '2026-12-01T08:00:00.000Z', lat: -4.26, lng: 15.24, precision: 12, gps_at: '2026-12-01T07:59:58.000Z' });
});

test('GPS refusé : on enregistre quand même l\'heure', async () => {
  const pos = () => Promise.reject({ code: 1, message: 'denied' });
  expect(await enregistrerArrivee(pos, maintenant)).toEqual({ at: '2026-12-01T08:00:00.000Z', gps_motif: 'refuse' });
});

test('GPS indisponible ou trop long', async () => {
  const panne = () => Promise.reject({ code: 2, message: 'unavailable' });
  expect((await enregistrerArrivee(panne, maintenant)).gps_motif).toBe('indisponible');
  const jamais = () => new Promise<GeolocationPosition>(() => {});
  expect((await enregistrerArrivee(jamais, maintenant, 20)).gps_motif).toBe('indisponible');
});

test('rattrapage du GPS pendant la visite : position assez précise et prise après l’arrivée', async () => {
  const { positionRetenue } = await import('./arrivee');
  const arrivee = '2026-12-01T08:00:00.000Z';
  const p = (accuracy: number, t: string) => ({ coords: { latitude: -4.26, longitude: 15.24, accuracy }, timestamp: Date.parse(t) }) as GeolocationPosition;
  expect(positionRetenue(p(35, '2026-12-01T08:12:00Z'), arrivee)).toBe(true);
  expect(positionRetenue(p(100, '2026-12-01T08:12:00Z'), arrivee)).toBe(true);
  expect(positionRetenue(p(180, '2026-12-01T08:12:00Z'), arrivee)).toBe(false);      // trop imprécise pour situer le DAB
  expect(positionRetenue(p(10, '2026-12-01T07:55:00Z'), arrivee)).toBe(false);       // antérieure : peut-être le DAB précédent
});

test('rattrapage du GPS : refusé longtemps après l’arrivée (fiche reprise le lendemain, trajet vers l’agence suivante)', async () => {
  const { positionRetenue, FENETRE_RATTRAPAGE_MIN } = await import('./arrivee');
  const arrivee = '2026-12-01T08:00:00.000Z';
  const p = (t: string) => ({ coords: { latitude: -4.26, longitude: 15.24, accuracy: 20 }, timestamp: Date.parse(t) }) as GeolocationPosition;
  expect(FENETRE_RATTRAPAGE_MIN).toBe(90);
  expect(positionRetenue(p('2026-12-01T09:29:00Z'), arrivee)).toBe(true);
  expect(positionRetenue(p('2026-12-01T09:31:00Z'), arrivee)).toBe(false);
  expect(positionRetenue(p('2026-12-02T08:00:00Z'), arrivee)).toBe(false);
});

test('la veille GPS s’arrête d’elle-même après la fenêtre de rattrapage (batterie de la seule tablette)', async () => {
  const { suivrePosition, FENETRE_RATTRAPAGE_MIN } = await import('./arrivee');
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-01T08:10:00Z'));
  const clearWatch = vi.fn();
  vi.stubGlobal('navigator', { geolocation: { watchPosition: vi.fn(() => 7), clearWatch } });
  suivrePosition('2026-12-01T08:00:00.000Z', () => undefined);
  vi.advanceTimersByTime((FENETRE_RATTRAPAGE_MIN - 10) * 60000 - 1000);
  expect(clearWatch).not.toHaveBeenCalled();
  vi.advanceTimersByTime(2000);
  expect(clearWatch).toHaveBeenCalledWith(7);
  // une arrivée déjà trop ancienne : on ne démarre même pas la veille
  const watch = vi.fn(() => 8); clearWatch.mockClear();
  vi.stubGlobal('navigator', { geolocation: { watchPosition: watch, clearWatch } });
  suivrePosition('2026-11-30T08:00:00.000Z', () => undefined);
  expect(watch).not.toHaveBeenCalled();
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });
