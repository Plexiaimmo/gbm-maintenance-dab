import { estAbandonnee } from './completude';

/** DAB de l'agence choisie qui n'ont encore aucune fiche : avant de créer un « nouveau » DAB, on les propose
 *  (le code de la liste ne correspond pas toujours à l'étiquette collée sur la machine). */
export function dabsNonReleves<D extends { id: string; site_id?: string | null }>(
  siteId: string | null | undefined, dabs: D[],
  fiches: { dab_id: string; statut: string; identification?: { visite_impossible?: string } }[],
): D[] {
  if (!siteId) return [];
  const releves = new Set(fiches.filter((f) => !estAbandonnee(f)).map((f) => f.dab_id));
  return dabs.filter((d) => d.site_id === siteId && !releves.has(d.id));
}
