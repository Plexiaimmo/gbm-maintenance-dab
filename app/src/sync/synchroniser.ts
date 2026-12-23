import type { SupabaseClient } from '@supabase/supabase-js';
import { db } from '../local/db';
import type { Dab, Fiche, Photo } from '../domaine/types';

export type Bilan = { envoyes: number; restants: number; rejetes: number; erreur?: 'session' | 'reseau' };
type Res = { error: { message: string; code?: string } | null; status?: number };

class ErreurSession extends Error {}
class ErreurReseau extends Error {}
/** Refus définitif du serveur (droits, contrainte) : réessayer ne servira à rien. */
class ErreurRejet extends Error {}

const sansSync = <T extends object>(o: T) => {
  const { sync: _s, supprimee: _x, donnees: _d, type: _t, televersee: _v, rejet: _r, ...reste } = o as Record<string, unknown>;
  return reste;
};
const empreinte = (o: unknown) => JSON.stringify(o, (_k, v) => (v instanceof ArrayBuffer ? `octets:${v.byteLength}` : v));
const statutHttp = (r: Res) => Number(r.status ?? (r.error as { status?: number; statusCode?: string } | null)?.status
  ?? (r.error as { statusCode?: string } | null)?.statusCode ?? 0);
const estPermanent = (r: Res) => {
  const st = statutHttp(r);
  return (st >= 400 && st < 500 && ![401, 408, 429].includes(st)) || /^(22|23|42|P0)/.test(r.error?.code ?? '');
};
const estSession = (r: Res) => r.status === 401 || r.error?.code === 'PGRST301' || /jwt|token/i.test(r.error?.message ?? '');

let enCours: Promise<Bilan> | null = null;

/** Envoie tout ce qui est « à envoyer ». Idempotent, reprend où il s'était arrêté, un seul envoi à la fois. */
export function synchroniser(client: SupabaseClient): Promise<Bilan> {
  enCours ??= executer(client).finally(() => { enCours = null; });
  return enCours;
}

async function executer(client: SupabaseClient): Promise<Bilan> {
  let envoyes = 0;
  let rafraichi = false;

  async function appel(f: () => PromiseLike<Res>): Promise<void> {
    let r = await f();
    if (r.error && estSession(r) && !rafraichi) {
      rafraichi = true;
      const { error } = await client.auth.refreshSession();
      if (error) throw new ErreurSession();
      r = await f();
    }
    if (r.error) {
      if (estSession(r)) throw new ErreurSession();
      if (estPermanent(r)) throw new ErreurRejet(r.error.message);
      throw new ErreurReseau(r.error.message);
    }
  }

  /** Marque envoyé seulement si l'enregistrement n'a pas changé pendant l'envoi. */
  async function marquer(table: string, cle: unknown, avant: object, patch: Record<string, unknown> = {}) {
    // un élément refusé auparavant est enfin passé : on retire l'alerte côté serveur (au mieux)
    if ((avant as { rejet?: string }).rejet) {
      patch = { ...patch, rejet: undefined };
      try { await client.from('refus_sync').delete().match({ table_nom: table, cle: cleTexte(cle) }); } catch { /* sans gravité */ }
    }
    await db.transaction('rw', db.table(table), async () => {
      const t = db.table(table);
      const maintenant = await t.get(cle as never);
      if (maintenant && empreinte(maintenant) === empreinte(avant)) await t.update(cle as never, { sync: 'envoye', ...patch });
    });
    envoyes++;
  }

  /** Exécute l'envoi d'un enregistrement ; un refus définitif le met de côté au lieu de bloquer la file. */
  async function chaque(table: string, cle: unknown, envoi: () => Promise<void>) {
    try { await envoi(); } catch (e) {
      if (!(e instanceof ErreurRejet)) throw e;
      const ligne = (await db.table(table).get(cle as never)) as { fiche_id?: string } | undefined;
      await mettreDeCote(db.table(table), cle, e.message);
      // l'administrateur voit le refus dans son suivi, rattaché à sa fiche (au mieux : sans réseau, la tablette garde l'information)
      const fiche_id = table === 'fiches' ? String(cle) : ligne?.fiche_id ?? null;
      try { await client.from('refus_sync').upsert([{ table_nom: table, cle: cleTexte(cle), motif: e.message, fiche_id }], { onConflict: 'consultant_id,table_nom,cle' }); }
      catch { /* sans gravité */ }
    }
  }

  try {
    await recupererStatuts(client);
    await reessayerRefus();

    for (const d of await db.dab.where('sync').equals('a_envoyer').toArray() as Dab[]) await chaque('dab', d.id, async () => {
      let r: Res = await client.from('dab').insert([sansSync(d)]);
      let code = d.code;
      // Code déjà pris par un AUTRE DAB du serveur : on prend le numéro suivant plutôt que de fusionner deux machines.
      for (let essai = 0; r.error?.code === '23505' && essai < 20; essai++) {
        // par l'identité, pas par le code : un doublon fusionné garde son code mais n'est plus visible de la tablette
        const { data, error } = await client.from('dab').select('id').eq('id', d.id);
        if (error) { r = { error }; break; }
        if ((data as { id: string }[] | null)?.length) { r = { error: null }; break; } // déjà envoyé lors d'un essai précédent
        code = codeSuivant(code);
        r = await client.from('dab').insert([{ ...sansSync(d), code }]);
      }
      if (code !== d.code && !r.error) {
        await db.dab.update(d.id, { code, sync: 'envoye' });
        envoyes++;
        return;
      } else if (r.error) await appel(async () => r);
      await marquer('dab', d.id, d);
    });
    for (const f of await db.fiches.where('sync').equals('a_envoyer').toArray() as Fiche[]) await chaque('fiches', f.id, async () => {
      // une fiche renvoyée non retouchée : le serveur a déjà la bonne version, on n'écrase pas le renvoi
      if (f.statut !== 'renvoyee') {
        try { await appel(() => client.from('fiches').upsert([sansSync(f)], { onConflict: 'id' })); }
        catch (e) {
          // l'administrateur a supprimé cette fiche : le serveur refuse de la recréer, la tablette l'oublie avec tout son contenu
          if (e instanceof ErreurRejet && /FICHE_SUPPRIMEE/.test(e.message)) { await oublierFiche(f.id); return; }
          throw e;
        }
      }
      await marquer('fiches', f.id, f);
    });
    // Une fiche refusée par le serveur (ex. son DAB n'existe plus) n'accepte aucun de ses éléments : on ne les réessaie pas
    // un par un à chaque envoi (centaines d'appels inutiles sur un réseau faible) ; ils repartent quand la fiche passe.
    // seulement les fiches que le serveur ne connaît pas (son DAB manque) : leurs éléments seraient refusés eux aussi ;
    // une fiche connue du serveur dont une mise à jour est refusée pour une autre raison laisse partir ses éléments
    const refusees = new Set((await db.fiches.where('sync').equals('rejete')
      .filter((x) => /foreign key|23503/i.test((x as { rejet?: string }).rejet ?? '')).primaryKeys()) as string[]);
    const ecarte = async (t: TableEcrivable, cle: unknown, ficheId: string) => {
      if (!refusees.has(ficheId)) return false;
      await mettreDeCote(t, cle, 'Fiche refusée par le serveur');
      return true;
    };
    for (const r of await db.reponses.where('sync').equals('a_envoyer').toArray()) if (!(await ecarte(db.reponses, [r.fiche_id, r.item_id], r.fiche_id))) await chaque('reponses', [r.fiche_id, r.item_id], async () => {
      await appel(() => client.from('reponses_checklist').upsert([sansSync(r)], { onConflict: 'fiche_id,item_id' }));
      await marquer('reponses', [r.fiche_id, r.item_id], r);
    });
    for (const e of await db.etats.where('sync').equals('a_envoyer').toArray()) if (!(await ecarte(db.etats, [e.fiche_id, e.module], e.fiche_id))) await chaque('etats', [e.fiche_id, e.module], async () => {
      await appel(() => client.from('etats_modules').upsert([sansSync(e)], { onConflict: 'fiche_id,module' }));
      await marquer('etats', [e.fiche_id, e.module], e);
    });
    for (const p of await db.pieces.where('sync').equals('a_envoyer').toArray()) if (!(await ecarte(db.pieces, p.id, p.fiche_id))) await chaque('pieces', p.id, async () => {
      if (p.supprimee) {
        await appel(() => client.from('pieces_a_prevoir').delete().in('id', [p.id]));
        await db.pieces.delete(p.id); envoyes++;
      } else {
        await appel(() => client.from('pieces_a_prevoir').upsert([sansSync(p)], { onConflict: 'id' }));
        await marquer('pieces', p.id, p);
      }
    });
    for (const d of await db.demandes.where('sync').equals('a_envoyer').toArray()) await chaque('demandes', d.id, async () => {
      await appel(() => client.from('demandes_fiche').upsert([{ id: d.id, fiche_id: d.fiche_id, motif: d.motif, at: d.at }], { onConflict: 'id' }));
      await marquer('demandes', d.id, d);
    });
    for (const p of await db.photos.where('sync').equals('a_envoyer').toArray() as Photo[]) if (!(await ecarte(db.photos, p.id, p.fiche_id))) await chaque('photos', p.id, async () => {
      const chemin = `fiches/${p.fiche_id}/${p.id}.${p.type === 'image/png' ? 'png' : 'jpg'}`;
      if (p.donnees) {
        const corps = new Blob([p.donnees], { type: p.type ?? 'image/jpeg' });
        await appel(() => client.storage.from('photos').upload(chemin, corps, { upsert: true, contentType: corps.type }));
      }
      await appel(() => client.from('photos').upsert([{ id: p.id, fiche_id: p.fiche_id, cible: p.cible, storage_path: chemin,
        prise_at: p.prise_at, prise_tablette_at: p.prise_tablette_at }], { onConflict: 'id' }));
      await marquer('photos', p.id, p, { donnees: undefined, televersee: true });
    });
    return { envoyes, restants: await restants(), rejetes: await compter('rejete') };
  } catch (e) {
    return { envoyes, restants: await restants(), rejetes: await compter('rejete'), erreur: e instanceof ErreurSession ? 'session' : 'reseau' };
  }
}

/** Récupère les décisions de l'admin (renvoyée, validée) sur les fiches déjà envoyées. */
async function recupererStatuts(client: SupabaseClient) {
  const { data: u } = await client.auth.getUser();
  if (!u?.user) return;
  const { data } = await client.from('fiches').select('id, statut, motif_renvoi').eq('consultant_id', u.user.id);
  if (Array.isArray(data)) {
    // Fiche déjà reçue par le serveur puis supprimée par l'administrateur : on la retire de la tablette, sinon un simple
    // toucher la recréerait. Seulement si TOUT ce qui la compose est déjà envoyé (jamais de saisie perdue), et seulement
    // si le serveur confirme la suppression : une liste vide est aussi ce que reçoit un compte désactivé ou coupé.
    const connues = new Set((data as { id: string }[]).map((x) => x.id));
    // seulement les fiches du compte connecté : celles d'un autre compte ne sont pas dans la réponse du serveur
    const absentes = (await db.fiches.where('sync').equals('envoye').toArray()).filter((f) => f.consultant_id === u.user!.id && !connues.has(f.id));
    const { data: preuve } = absentes.length ? await client.rpc('fiches_supprimees_parmi', { p_ids: absentes.map((f) => f.id) }) : { data: null };
    const supprimees = new Set(Array.isArray(preuve) ? preuve as string[] : []);
    for (const f of absentes) {
      if (!supprimees.has(f.id)) continue;
      const enAttente = (await Promise.all([db.reponses, db.etats, db.pieces, db.photos, db.demandes]
        .map((t) => (t as typeof db.photos).where('fiche_id').equals(f.id).filter((x) => x.sync !== 'envoye').count()))).some((n) => n > 0);
      if (enAttente) continue;
      await db.transaction('rw', [db.fiches, db.reponses, db.etats, db.pieces, db.photos, db.demandes], async () => {
        for (const t of [db.reponses, db.etats, db.pieces, db.photos, db.demandes] as unknown as (typeof db.photos)[]) await t.where('fiche_id').equals(f.id).delete();
        await db.fiches.delete(f.id);
      });
    }
  }
  for (const s of (data ?? []) as Pick<Fiche, 'id' | 'statut' | 'motif_renvoi'>[]) {
    const f = await db.fiches.get(s.id);
    if (!f || f.statut === s.statut) continue;
    if (s.statut === 'validee') {
      await db.fiches.update(s.id, { statut: 'validee', sync: 'envoye' });
      // une fiche validée n'accepte plus de modifications : ce qui restait à envoyer est mis de côté
      for (const t of [db.reponses, db.etats, db.pieces, db.photos] as unknown as (typeof db.photos)[])
        for (const cle of await t.where('fiche_id').equals(s.id).filter((x) => x.sync === 'a_envoyer').primaryKeys()) {
          await mettreDeCote(t, cle, 'Fiche déjà validée');
          // l'administrateur doit le savoir : il a validé une fiche dont tout n'était pas arrivé
          try { await client.from('refus_sync').upsert([{ table_nom: t.name, cle: cleTexte(cle), motif: 'Fiche déjà validée', fiche_id: s.id }], { onConflict: 'consultant_id,table_nom,cle' }); }
          catch { /* sans gravité */ }
        }
    }
    // le renvoi l'emporte sur une fiche « terminée » de la tablette, même modifiée depuis : sinon l'envoi l'écraserait
    else if (s.statut === 'renvoyee' && (f.statut === 'terminee' || f.statut === 'validee')) {
      // « validee » → « renvoyee » : l'admin a rouvert la fiche à la demande du consultant, qui peut la corriger de nouveau
      await db.fiches.update(s.id, { statut: 'renvoyee', motif_renvoi: s.motif_renvoi });
      await db.demandes.where('fiche_id').equals(s.id).delete();
    }
  }
}

/** Retire de la tablette une fiche et tout ce qui la compose (fiche supprimée par l'administrateur). */
async function oublierFiche(id: string) {
  const enfants = [db.reponses, db.etats, db.pieces, db.photos, db.demandes] as unknown as (typeof db.photos)[];
  await db.transaction('rw', [db.fiches, ...enfants], async () => {
    for (const t of enfants) await t.where('fiche_id').equals(id).delete();
    await db.fiches.delete(id);
  });
}

type TableEcrivable = { name: string; db: { transaction: (m: 'rw', t: never, f: () => Promise<void>) => Promise<void> };
  get: (k: never) => Promise<unknown>; put: (o: never) => Promise<unknown>; schema: { primKey: { keyPath?: string | string[] } } };

/** Réécrit l'enregistrement ENTIER (une mise à jour partielle de Dexie perd les octets des photos), dans une transaction
 *  qui relit l'enregistrement : une saisie faite entre-temps (réponse, photo reprise) n'est jamais écrasée par l'ancienne
 *  version. N'écrit que si l'enregistrement est encore dans l'état attendu. */
export async function ecrireSiToujours(t: TableEcrivable, cle: unknown, attendu: 'a_envoyer' | 'rejete', patch: Record<string, unknown>) {
  await t.db.transaction('rw', t as never, async () => {
    const cur = await t.get(cle as never) as Record<string, unknown> | undefined;
    if (cur && cur.sync === attendu) await t.put({ ...cur, ...patch } as never);
  });
}

const mettreDeCote = (t: TableEcrivable, cle: unknown, motif: string) => ecrireSiToujours(t, cle, 'a_envoyer', { sync: 'rejete', rejet: motif });

async function compter(etat: 'a_envoyer' | 'rejete'): Promise<number> {
  const n = await Promise.all([db.dab, db.fiches, db.reponses, db.etats, db.pieces, db.photos, db.demandes]
    .map((t) => (t as typeof db.photos).where('sync').equals(etat).count()));
  return n.reduce((a, b) => a + b, 0);
}
export const restants = () => compter('a_envoyer');
export const rejetes = () => compter('rejete');

const cleTexte = (cle: unknown) => (Array.isArray(cle) ? cle.join('|') : String(cle));

/** BANQUE-VILLE-AGENCE-3 → BANQUE-VILLE-AGENCE-4 ; un code sans numéro final reçoit « -2 ». */
export function codeSuivant(code: string): string {
  const m = code.match(/^(.*)-(\d+)$/);
  return m ? `${m[1]}-${Number(m[2]) + 1}` : `${code}-2`;
}

/** Les refus sont retentés à chaque envoi (une correction côté serveur ou tablette peut les débloquer), sauf ceux d'une fiche validée. */
async function reessayerRefus() {
  const dabs = new Set((await db.dab.toCollection().primaryKeys()) as string[]);
  // une fiche refusée parce que son DAB n'existe plus (supprimé du serveur et absent de la tablette) ne passera pas tant
  // que le DAB n'est pas rétabli : on ne la réessaie pas à chaque envoi (elle repart dès que le DAB revient dans la liste)
  const dabSupprime = (x: { rejet?: string; dab_id?: string }) => !!x.dab_id && /foreign key|23503/i.test(x.rejet ?? '') && !dabs.has(x.dab_id);
  // ses éléments restent de côté eux aussi (inutile de les réécrire à chaque envoi)
  const enAttenteDuDab = new Set((await db.fiches.where('sync').equals('rejete').filter((x) => dabSupprime(x as never)).primaryKeys()) as string[]);
  for (const t of [db.dab, db.fiches, db.reponses, db.etats, db.pieces, db.photos] as unknown as (typeof db.photos)[]) {
    const refus = await t.where('sync').equals('rejete').filter((x) => (x as { rejet?: string }).rejet !== 'Fiche déjà validée'
      && !(t.name === 'fiches' ? enAttenteDuDab.has((x as { id: string }).id) : enAttenteDuDab.has((x as { fiche_id?: string }).fiche_id ?? ''))).toArray();
    // réécriture entière, atomique et relue (comme mettreDeCote) : ni octets de photo perdus, ni saisie écrasée
    const kp = (t as unknown as TableEcrivable).schema.primKey.keyPath;
    for (const r of refus) {
      const rec = r as unknown as Record<string, unknown>;
      const cle = Array.isArray(kp) ? kp.map((k) => rec[k]) : rec[kp as string];
      await ecrireSiToujours(t as unknown as TableEcrivable, cle, 'rejete', { sync: 'a_envoyer' });
    }
  }
}
