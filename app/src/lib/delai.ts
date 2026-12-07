/** fetch qui abandonne une requête restée sans réponse (5G connectée mais sans débit) : la synchro réessaie ensuite.
 *  Le délai est large pour laisser passer une photo sur un réseau lent. */
export function fetchAvecDelai(f: typeof fetch = fetch, ms = 90_000): typeof fetch {
  return (entree, init = {}) => {
    const delai = new AbortController();
    const t = setTimeout(() => delai.abort(new DOMException('Délai dépassé', 'TimeoutError')), ms);
    const appelant = init.signal;
    if (appelant) {
      if (appelant.aborted) delai.abort(appelant.reason);
      else appelant.addEventListener('abort', () => delai.abort(appelant.reason), { once: true });
    }
    return f(entree, { ...init, signal: delai.signal }).finally(() => clearTimeout(t));
  };
}
