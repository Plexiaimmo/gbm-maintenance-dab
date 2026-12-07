import { expect, test, vi } from 'vitest';
import { fetchAvecDelai } from './delai';

test('une requête qui ne répond pas est abandonnée après le délai (la synchro peut réessayer)', async () => {
  vi.useFakeTimers();
  const fauxFetch = vi.fn((_u: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_ok, ko) => {
    init?.signal?.addEventListener('abort', () => ko(new DOMException('délai', 'AbortError')));
  }));
  const p = fetchAvecDelai(fauxFetch as never, 1000)('https://x');
  const attendu = expect(p).rejects.toThrow();
  await vi.advanceTimersByTimeAsync(1100);
  await attendu;
  vi.useRealTimers();
});

test('le signal d’annulation de l’appelant est conservé', async () => {
  const ctrl = new AbortController();
  const fauxFetch = vi.fn((_u: RequestInfo | URL, init?: RequestInit) => new Promise<Response>((_ok, ko) => {
    init?.signal?.addEventListener('abort', () => ko(new DOMException('annulé', 'AbortError')));
  }));
  const p = fetchAvecDelai(fauxFetch as never, 60_000)('https://x', { signal: ctrl.signal });
  ctrl.abort();
  await expect(p).rejects.toThrow();
});
