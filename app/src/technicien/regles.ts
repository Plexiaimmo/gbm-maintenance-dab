import type { ChecklistItem } from '../domaine/types';
import type { Appel, Intervention, Priorite } from './types';

export const PRIORITES: Record<Priorite, string> = { critique: 'Critique', haute: 'Haute', normale: 'Normale', basse: 'Basse' };
const RANG: Record<Priorite, number> = { critique: 0, haute: 1, normale: 2, basse: 3 };
export const STATUTS_APPEL: Record<string, string> = {
  recu: 'À prendre', pris: 'Pris', en_cours: 'En cours', en_attente: 'En attente', resolu: 'Résolu, à valider', cloture: 'Clôturé',
  resolu_distance: 'Résolu à distance', hors_gbm: 'Hors GBM', sans_suite: 'Sans suite', annule: 'Annulé',
};
export const STATUTS_INTER: Record<string, string> = { en_route: 'En route', sur_site: 'Sur site', terminee: 'À valider', validee: 'Validée', renvoyee: 'À corriger', annulee: 'Annulée' };
export const OUVERTS = ['recu', 'pris', 'en_cours', 'en_attente'];

/** Le plus pressé d'abord : priorité, puis échéance, puis ancienneté. */
export function trierAppels<T extends Pick<Appel, 'priorite' | 'echeance_remise' | 'appele_at'>>(l: T[]): T[] {
  const e = (a: T) => (a.echeance_remise ? Date.parse(a.echeance_remise) : Infinity);
  return [...l].sort((a, b) => RANG[a.priorite] - RANG[b.priorite] || (e(a) === e(b) ? 0 : e(a) - e(b)) || Date.parse(a.appele_at) - Date.parse(b.appele_at));
}

/** Une date sans heure (2026-12-31) reste ce jour-là, quel que soit le fuseau de l'appareil. */
export const jourSeul = (s: string) => s.slice(0, 10).split('-').reverse().join('/');

export function duree(ms: number): string {
  const m = Math.floor(Math.abs(ms) / 60000), j = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  if (j) return `${j} j ${h} h`;
  return h ? `${h} h ${String(m % 60).padStart(2, '0')}` : `${m} min`;
}

/** Le chrono à montrer : l'arrivée tant que personne n'est venu, puis la remise en service. */
export function chrono(a: Pick<Appel, 'statut' | 'echeance_arrivee' | 'echeance_remise'>, maintenant: number): { texte: string; ton: 'ok' | 'attention' | 'nok' | 'pause' } | null {
  if (a.statut === 'en_attente') return { texte: 'Chrono en pause', ton: 'pause' };
  const [e, quoi] = a.echeance_arrivee ? [a.echeance_arrivee, 'Arriver'] : [a.echeance_remise, 'Remettre en service'];
  if (!e) return null;
  const reste = Date.parse(e) - maintenant;
  if (reste < 0) return { texte: `${quoi} : retard de ${duree(reste)}`, ton: 'nok' };
  return { texte: `${quoi} dans ${duree(reste)}`, ton: reste < 2 * 3600_000 ? 'attention' : 'ok' };
}

/** Points de contrôle qui concernent ce DAB (« Tous », ou la marque ou le modèle cité). */
export function pointsPour(items: ChecklistItem[], marque: string | null, modele: string | null): ChecklistItem[] {
  const m = `${marque ?? ''} ${modele ?? ''}`.toLowerCase();
  return items.filter((i) => i.actif && (i.modele === 'Tous' || m.includes(i.modele.toLowerCase()))).sort((a, b) => a.ordre - b.ordre);
}

/** La fiche préventive à rouvrir pour ce DAB : en cours, ou terminée dans la période actuelle. Une fiche d'une période passée n'empêche pas la nouvelle. */
export function preventifARouvrir(l: Pick<Intervention, 'id' | 'dab_id' | 'statut' | 'arrivee_at'>[], dab: string, periode: string) {
  return l.find((i) => i.dab_id === dab && (['sur_site', 'renvoyee'].includes(i.statut) || (i.statut === 'terminee' && (i.arrivee_at ?? '') >= periode)));
}

export interface Manque { etape: string; texte: string }
/** Preuves minimales pour terminer (spec 5.6). Rien d'autre ne bloque. */
export function manques(i: Intervention, cibles: Set<string>, points: ChecklistItem[], reparable: (pn: string) => boolean): Manque[] {
  const m: Manque[] = [];
  const il = (etape: string, texte: string) => m.push({ etape, texte });
  const partage = !!i.liee_a; // arrivée et signature sont sur la fiche curative de la même visite
  if (!i.arrivee_at) il('arrivee', 'Votre arrivée sur site');
  if (!partage && !cibles.has('arrivee')) il('arrivee', "Photo du DAB à l'arrivée");
  if (i.type === 'curatif') {
    if (!i.diagnostic.module) il('diagnostic', 'Module en cause');
    if (!i.diagnostic.cause) il('diagnostic', 'Cause de la panne');
    if (!i.resultat) il('resultat', 'Résultat de la visite');
    if (i.resultat && i.resultat !== 'repare' && !i.resultat_motif) il('resultat', 'Motif du résultat');
    if (i.resultat === 'repare' && !i.test_ok) il('resultat', 'Test de fonctionnement');
    if (i.resultat === 'repare' && !cibles.has('apres')) il('resultat', 'Photo après réparation');
    if (i.resultat === 'hors_gbm' && !cibles.has('hors_gbm')) il('resultat', 'Photo de la cause Hors GBM');
  } else {
    const rep = new Map(i.reponses.map((r) => [r.item_id, r]));
    const sans = points.filter((p) => !rep.has(p.id));
    if (sans.length) il('controle', `${sans.length} point${sans.length > 1 ? 's' : ''} sans réponse`);
    for (const p of points) if (rep.get(p.id)?.valeur === 'NOK') {
      if (!rep.get(p.id)?.commentaire?.trim()) il('controle', `Commentaire : ${p.libelle}`);
      if (!cibles.has(`item:${p.id}`)) il('controle', `Photo : ${p.libelle}`);
    }
  }
  for (const p of i.pieces) {
    if (!p.pose_pn && !p.retrait_sn && !p.retrait_illisible) il('pieces', 'Numéro de la pièce retirée');
    if (p.retrait_illisible && !cibles.has(`piece:${p.id}`)) il('pieces', `Photo de la pièce retirée au numéro illisible (${p.retrait_pn || p.pose_pn || 'pièce'})`);
    if (p.pose_pn && reparable(p.pose_pn) && !p.retrait_sn && !p.retrait_illisible && !p.motif_non_retour) il('pieces', `Pièce retirée à la place de ${p.pose_pn}`);
  }
  if (!partage && !cibles.has('signature') && !i.cloture.motif_absence) il('cloture', "Signature, ou motif d'absence");
  if (!partage && cibles.has('signature') && !i.cloture.nom) il('cloture', 'Nom du signataire');
  return m;
}
