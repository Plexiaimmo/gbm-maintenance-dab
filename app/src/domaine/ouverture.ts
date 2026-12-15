import { estAbandonnee } from './completude';

/** La fiche à rouvrir quand le consultant touche un DAB : sa fiche la plus récente, qu'elle soit en cours, rendue,
 *  renvoyée ou déjà validée (alors en lecture seule). Jamais une fiche d'un autre consultant ni une fiche abandonnée.
 *  Sans fiche, le consultant repart sur une nouvelle arrivée. */
export function ficheAOuvrir<F extends { consultant_id: string; statut: string; arrivee_at: string; identification?: { visite_impossible?: string } }>(
  fichesDuDab: F[], moi: string): F | undefined {
  return fichesDuDab
    .filter((f) => f.consultant_id === moi && !estAbandonnee(f))
    .sort((a, b) => b.arrivee_at.localeCompare(a.arrivee_at))[0];
}
