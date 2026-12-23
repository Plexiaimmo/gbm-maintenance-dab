// Alerte de quotas : Mo = 1 000 000 octets, Go = 1 000 000 000 octets.
export type Quotas = { base_octets: number; photos_octets: number };

const MO = 1_000_000;
const GO = 1_000_000_000;
const SEUIL = 70;

const LIMITES = [
  { cle: 'base_octets', nom: 'Base', limite: 500 * MO, libelleLimite: '500 Mo' },
  { cle: 'photos_octets', nom: 'Photos', limite: GO, libelleLimite: '1 Go' },
] as const;

const taille = (o: number): string => (o >= GO ? `${(o / GO).toFixed(1).replace('.', ',')} Go` : `${Math.round(o / MO)} Mo`);

/** Une ligne par quota à 70 % ou plus (séparées par un saut de ligne) ; null sous le seuil. */
export function alerteQuotas(q: Quotas): string | null {
  const lignes = LIMITES.flatMap(({ cle, nom, limite, libelleLimite }) => {
    const pct = Math.floor((q[cle] * 100) / limite);
    return pct >= SEUIL ? [`${nom} : ${taille(q[cle])} sur ${libelleLimite} (${pct} %). Prévoir l'offre Pro (25 $/mois).`] : [];
  });
  return lignes.length ? lignes.join('\n') : null;
}
