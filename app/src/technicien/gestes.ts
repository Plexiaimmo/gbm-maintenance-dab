import { db } from '../local/db';
import { base } from './base';
import type { Appel, Intervention, Priorite } from './types';

const maintenant = () => new Date().toISOString();
/** Tout geste est d'abord écrit sur la tablette, puis envoyé : le réseau n'est jamais attendu. */
export const deposer = (fonction: string, args: Record<string, unknown>, objet: string) => base.gestes.add({ fonction, args, objet, at: maintenant(), par: localStorage.getItem('utilisateur') ?? '' });

export async function creerAppel(p: { dab_id: string; symptome: string; description: string; priorite: Priorite; a_l_arret: boolean; source: string; appelant: string; ref_banque: string; prendre: boolean }, moi: string): Promise<string> {
  const id = crypto.randomUUID(), at = maintenant();
  const d = await db.dab.get(p.dab_id);
  const s = d?.site_id ? await db.sites.get(d.site_id) : undefined;
  const b = s ? await db.banques.get(s.banque_id) : undefined;
  const a: Appel = { id, dab_id: p.dab_id, dab_code: d?.code ?? 'DAB', banque_code: b?.code ?? null, agence: s?.nom ?? null, ville: d?.ville ?? s?.ville ?? null, symptome: p.symptome,
    description: p.description || null, priorite: p.priorite, a_l_arret: p.a_l_arret, statut: p.prendre ? 'pris' : 'recu', technicien_id: p.prendre ? moi : null, appele_at: at, local: true };
  await base.transaction('rw', base.appels, base.gestes, async () => { await base.appels.put(a); await deposer('creer_appel', { p: { id, ...p, saisi_at: at } }, id); });
  return id;
}
export async function prendreAppel(id: string, moi: string) {
  await base.transaction('rw', base.appels, base.gestes, async () => {
    await base.appels.update(id, { technicien_id: moi, statut: 'pris', local: true });
    await deposer('prendre_appel', { p_id: id }, id);
  });
}
export async function reprendreAppel(id: string) {
  await base.transaction('rw', base.appels, base.gestes, async () => {
    await base.appels.update(id, { statut: 'pris', attente_motif: null, local: true });
    await deposer('reprendre_appel', { p_id: id, p_at: maintenant() }, id);
  });
}
export async function demanderPiece(p: { appel_id: string | null; pn: string; designation: string; quantite: number; commentaire: string }) {
  const id = crypto.randomUUID(), at = maintenant();
  await base.transaction('rw', base.demandes, base.gestes, async () => {
    await base.demandes.put({ id, pn: p.pn || null, designation: p.designation || null, quantite: p.quantite, statut: 'demandee', motif: null, demande_at: at });
    await deposer('demander_piece', { p: { id, ...p, demande_at: at } }, id);
  });
}
export async function ajouterDab(p: { banque_id: string; ville: string; agence: string; marque: string; modele: string; numero_serie: string; identifiant_banque: string }, moi: string) {
  const id = crypto.randomUUID();
  const b = await db.banques.get(p.banque_id);
  // Le code définitif est calculé par le serveur ; en attendant, un libellé lisible.
  await db.dab.put({ id, code: `${b?.code ?? ''} ${p.agence} (nouveau)`, site_id: null, marque: p.marque || null, modele: p.modele || null, numero_serie: p.numero_serie || null, ville: p.ville,
    origine: 'nouveau_a_verifier', cree_par: moi, agence_saisie: p.agence, code_banque: b?.code ?? null });
  await deposer('creer_dab', { p: { id, ...p } }, id);
  return id;
}

export function nouvelleIntervention(p: { type: 'curatif' | 'preventif'; dab_id: string; appel_id?: string | null; liee_a?: string | null }, moi: string, enRoute = false): Intervention {
  const at = maintenant();
  return { id: crypto.randomUUID(), type: p.type, appel_id: p.appel_id ?? null, liee_a: p.liee_a ?? null, dab_id: p.dab_id, technicien_id: moi, accompagnants: [], statut: enRoute ? 'en_route' : 'sur_site',
    parti_at: enRoute ? at : null, arrivee_at: enRoute ? null : at, fraude: {}, coffre: {}, identification: {}, diagnostic: {}, travaux: {}, modules: {}, cloture: {}, revision: 1, reponses: [], pieces: [], sync: 'a_envoyer' };
}
export async function commencer(i: Intervention) {
  await base.interventions.add(i);
  if (i.appel_id && i.type === 'curatif') await base.appels.update(i.appel_id, { statut: i.statut === 'en_route' ? 'pris' : 'en_cours', technicien_id: i.technicien_id, attente_motif: null });
}
/** Modifie la fiche : révision suivante, à renvoyer. Une fiche validée ne bouge plus. */
export async function modifier(id: string, change: (i: Intervention) => void) {
  await base.interventions.where('id').equals(id).modify((i) => {
    if (i.statut === 'validee' || i.statut === 'annulee') return;
    change(i);
    i.revision += 1; i.sync = 'a_envoyer'; delete i.refus;
  });
}
export const arriver = (id: string) => modifier(id, (i) => { i.statut = 'sur_site'; i.arrivee_at ??= maintenant(); });
/** Visite ouverte par erreur : l'appel redevient à traiter. */
export async function abandonner(id: string) {
  await modifier(id, (i) => { if (!i.termine_at) i.statut = 'annulee'; });
  const i = await base.interventions.get(id);
  if (i?.appel_id && i.type === 'curatif') await base.appels.update(i.appel_id, { statut: 'pris' });
}
export async function terminer(id: string) {
  await modifier(id, (i) => { i.statut = 'terminee'; i.termine_at = maintenant(); if (i.type === 'preventif') i.resultat = 'fait'; });
  const i = await base.interventions.get(id);
  if (i?.appel_id && i.type === 'curatif') await base.appels.update(i.appel_id, {
    statut: i.resultat === 'repare' ? 'resolu' : i.resultat === 'hors_gbm' ? 'hors_gbm' : i.resultat === 'attente' ? 'en_attente' : 'pris', attente_motif: i.resultat === 'attente' ? i.resultat_motif : null });
}
export const rouvrir = (id: string) => modifier(id, (i) => { i.statut = 'sur_site'; });

export async function garderPhoto(interventionId: string, cible: string, p: { blob: Blob; prise_at: Date | null; prise_tablette_at: Date }) {
  const avant = await base.photos.where({ intervention_id: interventionId, cible }).first();
  await base.photos.put({ id: avant?.id ?? crypto.randomUUID(), intervention_id: interventionId, cible, donnees: await p.blob.arrayBuffer(), type: p.blob.type || 'image/jpeg',
    prise_at: p.prise_at?.toISOString() ?? null, prise_tablette_at: p.prise_tablette_at.toISOString(), sync: 'a_envoyer' });
}

/** Position : la meilleure mesure obtenue en 25 s, sans jamais faire attendre le technicien. */
export function suivrePosition(id: string) {
  if (!navigator.geolocation) return void modifier(id, (i) => { i.gps_motif = 'indisponible'; });
  let meilleure = Infinity;
  const veille = navigator.geolocation.watchPosition((p) => {
    if (p.coords.accuracy >= meilleure) return;
    meilleure = p.coords.accuracy;
    void modifier(id, (i) => { i.arrivee_lat = p.coords.latitude; i.arrivee_lng = p.coords.longitude; i.arrivee_precision = p.coords.accuracy; i.gps_motif = null; });
    if (meilleure <= 20) navigator.geolocation.clearWatch(veille);
  }, (e) => { if (meilleure === Infinity) void modifier(id, (i) => { i.gps_motif = e.code === 1 ? 'refuse' : 'indisponible'; }); }, { enableHighAccuracy: true, timeout: 25_000 });
  setTimeout(() => navigator.geolocation.clearWatch(veille), 25_000);
}
