import type { SupabaseClient } from '@supabase/supabase-js';
import { toutLire } from '../lib/pagination';
import { base } from './base';
import type { Appel, Intervention, PhotoInter } from './types';

type Erreur = { message: string; code?: string; status?: number; statusCode?: string };
export type Bilan = { envoyes: number; refuses: number; erreur?: 'reseau' | 'session' | string };

/** Refus définitif (règle métier, droit, donnée) : on garde, on montre, on continue. Le reste se retente. */
export function classer(e: Erreur): 'refus' | 'session' | 'reseau' {
  const c = e.code ?? '';
  if (c === 'PGRST301' || c === 'PGRST303' || e.status === 401 || /jwt/i.test(e.message)) return 'session';
  if (/^(P0|22|23|42)/.test(c) || e.statusCode === '403' || e.statusCode === '413') return 'refus';
  return 'reseau';
}
class Arret extends Error { motif: 'reseau' | 'session'; constructor(motif: 'reseau' | 'session') { super(motif); this.motif = motif; } }

const CHAMPS_LOCAUX = ['sync', 'refus'] as const;
/** Identité de la tablette (pas de la personne) : distingue deux tablettes ouvertes avec le même compte. */
export function appareil(): string { let a = localStorage.getItem('appareil'); if (!a) { a = crypto.randomUUID(); localStorage.setItem('appareil', a); } return a; }
function charge(i: Intervention) {
  const p: Record<string, unknown> = { ...i, base: i.base ?? 0, appareil: appareil() };
  for (const c of CHAMPS_LOCAUX) delete p[c];
  // une fiche renvoyée et retouchée redevient une fiche en cours
  if (p.statut === 'renvoyee') p.statut = 'sur_site';
  return p;
}

type Reponse = { refus?: string | null; revision?: number; statut?: string } | null;
async function appeler(client: SupabaseClient, fonction: string, args: Record<string, unknown>): Promise<{ refus: string | null; data: Reponse }> {
  let error: Erreur | null, data: unknown;
  try { ({ data, error } = await client.rpc(fonction, args)); } catch { throw new Arret('reseau'); }
  if (!error) return { refus: (data as Reponse)?.refus ?? null, data: data as Reponse };
  const t = classer(error);
  if (t !== 'refus') throw new Arret(t);
  return { refus: error.message, data: null };
}

const aMoi = (moi: string) => (g: { par: string }) => !g.par || g.par === moi;
/** Créations : retentées à chaque passage, car d'autres saisies en dépendent (elles ne comptent qu'une fois sur le serveur). */
const CREATIONS = ['creer_dab', 'creer_appel', 'demander_piece'];
async function envoyerGestes(client: SupabaseClient, b: Bilan, moi: string, apresFiches: boolean) {
  for (const g of await base.gestes.filter((x) => aMoi(moi)(x) && (!x.refus || CREATIONS.includes(x.fonction)) && (x.fonction === 'reprendre_appel') === apresFiches).sortBy('seq')) {
    const { refus } = await appeler(client, g.fonction, g.args);
    if (refus) { await base.gestes.update(g.seq!, { refus }); b.refuses++; } else { await base.gestes.delete(g.seq!); b.envoyes++; }
  }
}

async function envoyer(client: SupabaseClient, b: Bilan, moi: string) {
  // 1. Les gestes, dans l'ordre : un appel ou un DAB créé ici doit exister avant la fiche qui s'y rattache.
  await envoyerGestes(client, b, moi, false);
  // 2. Les fiches entières, de la plus ancienne à la plus récente (le stock suit l'ordre des visites), la curative avant la
  // préventive de la même visite. Une frappe pendant l'envoi (révision plus haute) reste à envoyer.
  const quand = (i: Intervention) => i.termine_at ?? '9999';
  const fiches = (await base.interventions.where('sync').anyOf('a_envoyer', 'refuse').filter((i) => i.technicien_id === moi).toArray())
    .sort((x, y) => Number(!!x.liee_a) - Number(!!y.liee_a) || quand(x).localeCompare(quand(y)));
  for (const i of fiches) {
    const { refus, data } = await appeler(client, 'enregistrer_intervention', { p: charge(i) });
    await base.interventions.where('id').equals(i.id).modify((x) => {
      if (!refus) x.base = data?.revision ?? i.revision;
      if (x.revision !== i.revision) return;
      if (refus) { x.sync = 'refuse'; x.refus = refus; } else { x.sync = 'envoye'; delete x.refus; if (data?.revision) x.revision = data.revision; }
    });
    if (refus) b.refuses++; else b.envoyes++;
  }
  // 3. « L'attente est finie » vient après la fiche qui a créé l'attente.
  await envoyerGestes(client, b, moi, true);
}

/** Les photos partent en dernier, une par une : une photo qui ne passe pas n'empêche ni les autres, ni la réception des appels. */
async function envoyerPhotos(client: SupabaseClient, b: Bilan, moi: string) {
  let echecs = 0;
  for (const cle of await base.photos.where('sync').anyOf('a_envoyer', 'refuse').primaryKeys()) {
    const p = await base.photos.get(cle);
    if (!p?.donnees) continue;
    const i = await base.interventions.get(p.intervention_id);
    if (!i || i.technicien_id !== moi || (i.sync !== 'envoye' && !i.base)) continue; // la fiche d'abord
    const chemin = `interventions/${p.intervention_id}/${p.id}.${p.type === 'image/png' ? 'png' : 'jpg'}`;
    let refus: string | null = null;
    try {
      const { error } = await client.storage.from('photos').upload(chemin, new Blob([p.donnees], { type: p.type }), { upsert: i.statut !== 'validee', contentType: p.type });
      if (error && !/already exists|duplicate/i.test(error.message)) { const t = classer(error as unknown as Erreur); if (t !== 'refus') throw new Arret(t); refus = error.message; }
      refus ??= (await appeler(client, 'enregistrer_photo_intervention', { p: { id: p.id, intervention_id: p.intervention_id, cible: p.cible, storage_path: chemin, prise_at: p.prise_at, prise_tablette_at: p.prise_tablette_at } })).refus;
    } catch (e) {
      if (e instanceof Arret && e.motif === 'session') throw e;
      b.erreur = 'reseau';
      if (++echecs >= 3) return; // réseau vraiment absent : inutile d'épuiser la file
      continue;
    }
    await base.photos.where('id').equals(p.id).modify((x: PhotoInter) => {
      if (x.prise_tablette_at !== p.prise_tablette_at) return; // reprise pendant l'envoi
      if (refus) { x.sync = 'refuse'; x.refus = refus; } else { x.sync = 'envoye'; delete x.refus; }
    });
    if (refus) b.refuses++; else b.envoyes++;
  }
}

const JOURS_GARDES = 45;
/** Abandonne la saisie refusée de cette tablette (le bureau en garde une copie) : la version du bureau revient à la réception suivante. */
export const garderVersionBureau = (id: string) => base.interventions.delete(id);

async function recevoir(client: SupabaseClient, moi: string) {
  const depuis = new Date(Date.now() - JOURS_GARDES * 86400_000).toISOString();
  const lire = <T,>(q: (de: number, a: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>) => toutLire<T>(q as never);
  const [appels, listes, miennes, pieces, quantites, demandes, preventifs, personnes, notifs] = await Promise.all([
    lire<Appel>((d, a) => client.from('v_appels').select('*').or(`statut.in.(recu,pris,en_cours,en_attente),and(technicien_id.eq.${moi},maj_at.gte.${depuis})`).order('id').range(d, a)),
    lire((d, a) => client.from('listes').select('*').eq('actif', true).order('id').range(d, a)),
    lire<Record<string, unknown>>((d, a) => client.from('interventions').select('*, reponses:intervention_reponses(item_id, valeur, commentaire), pieces:intervention_pieces(*), photos:intervention_photos(id, cible, prise_at, prise_tablette_at, storage_path)')
      .eq('technicien_id', moi).or(`statut.neq.validee,maj_at.gte.${depuis}`).order('id').range(d, a)),
    lire((d, a) => client.from('pieces_serie').select('id, pn, sn, statut, etat, depuis, a_regulariser, technicien_id').eq('technicien_id', moi).order('id').range(d, a)),
    lire((d, a) => client.from('stock_quantites').select('pn, quantite').eq('technicien_id', moi).neq('quantite', 0).order('pn').range(d, a)),
    lire((d, a) => client.from('demandes_pieces').select('id, pn, designation, quantite, statut, motif, demande_at').eq('technicien_id', moi).gte('demande_at', depuis).order('id').range(d, a)),
    lire((d, a) => client.from('v_preventifs').select('*').neq('etat', 'fait').order('dab_id').range(d, a)),
    client.rpc('annuaire').then(({ data, error }) => { if (error) throw new Error(error.message); return data as never[]; }),
    client.from('notifications').select('*').order('id', { ascending: false }).limit(60).then(({ data, error }) => { if (error) throw new Error(error.message); return data as never[]; }),
  ]);
  await base.transaction('rw', base.tables, async () => {
    const enAttente = new Set((await base.gestes.toArray()).filter((g) => !g.refus || CREATIONS.includes(g.fonction)).map((g) => g.objet));
    const remplacer = async (t: { clear(): PromiseLike<void>; bulkPut(l: never[]): PromiseLike<unknown> }, l: unknown[]) => { await t.clear(); await t.bulkPut(l as never[]); };
    // Appels : ceux qui ont un geste non parti, ou une fiche non partie, gardent leur état local.
    const nonParties = new Set((await base.interventions.where('sync').notEqual('envoye').toArray()).map((i) => i.appel_id));
    const gardes = (await base.appels.toArray()).filter((a) => enAttente.has(a.id) || nonParties.has(a.id));
    await remplacer(base.appels, [...appels, ...gardes]);
    await remplacer(base.listes, listes); await remplacer(base.pieces, pieces); await remplacer(base.quantites, quantites);
    await remplacer(base.demandes, [...demandes, ...(await base.demandes.toArray()).filter((d) => enAttente.has(d.id))]);
    await remplacer(base.preventifs, preventifs); await remplacer(base.personnes, personnes); await remplacer(base.notifications, notifs);
    for (const brut of miennes) {
      const { photos, ...i } = brut as unknown as Intervention & { photos: (PhotoInter & { storage_path: string })[] };
      const local = await base.interventions.get(i.id);
      if (local && local.sync !== 'envoye') continue; // jamais d'écrasement : la personne tranche si le bureau a refusé sa saisie
      await base.interventions.put({ ...i, base: i.revision, sync: 'envoye' });
      for (const p of photos) if (!(await base.photos.get(p.id))) await base.photos.put({ id: p.id, intervention_id: i.id, cible: p.cible, type: 'image/jpeg', prise_at: p.prise_at, prise_tablette_at: p.prise_tablette_at, sync: 'envoye' });
    }
    // Place : les fiches validées, entièrement envoyées et anciennes quittent la tablette.
    const gardees = new Set(miennes.map((i) => i.id));
    for (const i of await base.interventions.where('sync').equals('envoye').toArray()) {
      if (gardees.has(i.id)) continue;
      if (await base.photos.where('intervention_id').equals(i.id).filter((p) => p.sync !== 'envoye').count()) continue;
      await base.photos.where('intervention_id').equals(i.id).delete();
      await base.interventions.delete(i.id);
    }
  });
}

let enCours: Promise<Bilan> | null = null;
/** Envoie puis reçoit. Un seul passage à la fois. */
export function synchroniserTechnicien(client: SupabaseClient, moi: string): Promise<Bilan> {
  enCours ??= (async () => {
    const b: Bilan = { envoyes: 0, refuses: 0 };
    try { await envoyer(client, b, moi); await recevoir(client, moi); await envoyerPhotos(client, b, moi); }
    catch (e) { b.erreur = e instanceof Arret ? e.motif : /jwt/i.test((e as Error).message) ? 'session' : 'reseau'; }
    return b;
  })().finally(() => { enCours = null; });
  return enCours;
}
/** Tablette partagée : chacun ne voit que son propre travail en attente ou refusé. */
const mesFiches = async (moi: string) => new Set(await base.interventions.filter((i) => i.technicien_id === moi).primaryKeys());
export async function enAttenteEnvoi(moi: string): Promise<number> {
  const m = await mesFiches(moi);
  return await base.gestes.filter((g) => !g.refus && aMoi(moi)(g)).count() + await base.interventions.where('sync').equals('a_envoyer').filter((i) => m.has(i.id)).count() + await base.photos.where('sync').equals('a_envoyer').filter((p) => m.has(p.intervention_id)).count();
}
export async function refusEnvoi(moi: string): Promise<{ cle: string; texte: string; geste?: number; fiche?: string; photo?: string }[]> {
  const noms: Record<string, string> = { creer_appel: 'Appel', prendre_appel: 'Prise d\'un appel', reprendre_appel: 'Reprise', demander_piece: 'Demande de pièce', creer_dab: 'Nouveau DAB' };
  const m = await mesFiches(moi);
  return [
    ...(await base.gestes.filter((g) => !!g.refus && aMoi(moi)(g)).toArray()).map((g) => ({ cle: `g${g.seq}`, texte: `${noms[g.fonction] ?? g.fonction} : ${g.refus}`, geste: g.seq })),
    ...(await base.interventions.where('sync').equals('refuse').filter((i) => m.has(i.id)).toArray()).map((i) => ({ cle: i.id, texte: `Fiche : ${i.refus}`, fiche: i.id })),
    ...(await base.photos.where('sync').equals('refuse').filter((p) => m.has(p.intervention_id)).toArray()).map((p) => ({ cle: p.id, texte: `Photo : ${p.refus}`, photo: p.id })),
  ];
}
