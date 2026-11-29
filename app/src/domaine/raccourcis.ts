import { MODULES, type Module } from './types';

/** Points d'un groupe du préventif encore sans réponse (« Tout ce groupe est OK » ne touche qu'eux). */
export function itemsSansReponse(items: { id: string; module?: string | null }[], reponses: { item_id: string; valeur?: string }[], module: string): string[] {
  return items.filter((i) => (i.module ?? 'Autres') === module && !reponses.some((r) => r.item_id === i.id)).map((i) => i.id);
}

/** Modules de la mécanique encore sans état (« Tous en bon état » ne touche qu'eux). */
export function modulesSansEtat(etats: { module: string; etat?: string }[]): Module[] {
  return MODULES.filter((m) => !etats.some((e) => e.module === m));
}

const PAR_GROUPE: Record<string, Module> = {
  'Lecteur carte': 'Lecteur de carte', Distributeur: 'Distributeur', Cassettes: 'Cassettes', Imprimantes: 'Imprimantes', PC: 'PC',
};

/** Module de la mécanique concerné par un point du préventif (pour ne pas redemander la même photo). */
export function moduleDuPoint(it: { module?: string | null; libelle: string }): Module | undefined {
  if (it.module && PAR_GROUPE[it.module]) return PAR_GROUPE[it.module];
  const l = it.libelle.toLowerCase();
  if (/epp|clavier/.test(l)) return 'EPP';
  if (/écran|ecran/.test(l)) return 'Écran';
  if (/serrure|porte/.test(l)) return 'Portes / serrures';
  if (/onduleur|ups/.test(l)) return 'Onduleur';
  return undefined;
}
