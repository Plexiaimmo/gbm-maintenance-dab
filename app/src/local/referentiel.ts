import type { SupabaseClient } from '@supabase/supabase-js';
import { db } from './db';
import { toutLire } from '../lib/pagination';

const TABLES = [
  ['dab', 'dab'], ['sites', 'sites'], ['banques', 'banques'], ['checklist_items', 'checklist'],
  ['articles', 'articles'], ['parametres', 'parametres'],
] as const;

/** Remplace le référentiel local par celui du serveur. Ne touche jamais aux saisies. */
export async function chargerReferentiel(client: SupabaseClient): Promise<{ dab: number }> {
  const lus: Record<string, unknown[]> = {};
  for (const [distante] of TABLES) {
    try {
      lus[distante] = await toutLire((de, a) => client.from(distante).select('*').range(de, a));
    } catch (e) {
      throw new Error(`Chargement de ${distante} impossible : ${(e as Error).message}`);
    }
  }
  // Un serveur qui ne renvoie aucun DAB ni aucun point de contrôle = compte mal configuré : on garde la tablette telle quelle.
  if (!lus.dab.length || !lus.checklist_items.length)
    throw new Error('Le serveur ne renvoie aucun DAB : compte à vérifier par Yousri. La liste de la tablette est conservée.');
  await db.transaction('rw', [...TABLES.map(([, locale]) => db.table(locale)), db.fiches], async () => {
    for (const [distante, locale] of TABLES) {
      const t = db.table(locale);
      if (locale === 'dab') {
        // garder les DAB ajoutés sur la tablette et pas encore acceptés par le serveur (en attente ou refusés)
        const enAttente = await t.where('sync').anyOf('a_envoyer', 'rejete').toArray();
        // et ceux créés sur le terrain qu'une fiche utilise alors que la liste du serveur, lue pendant l'envoi, ne les a pas encore
        const surServeur = new Set((lus[distante] as { id: string }[]).map((x) => x.id));
        const utilises = new Set((await db.fiches.toArray()).map((f) => f.dab_id));
        for (const x of await t.toArray() as { id: string; origine?: string }[])
          if (x.origine === 'nouveau_a_verifier' && utilises.has(x.id) && !surServeur.has(x.id) && !enAttente.some((e: { id: string }) => e.id === x.id)) enAttente.push(x);
        await t.clear();
        await t.bulkPut([...lus[distante], ...enAttente]);
      } else {
        await t.clear();
        await t.bulkPut(lus[distante]);
      }
    }
  });
  await retirerFichesOrphelines();
  return { dab: lus.dab.length };
}

/** Fiches dont le DAB n'existe plus (essais supprimés côté serveur) : retirées de la tablette, mais seulement
 *  si tout a déjà été envoyé et si la fiche a plus de 12 h ; la moindre saisie en attente garde la fiche entière. */
async function retirerFichesOrphelines() {
  const enfants = [db.reponses, db.etats, db.pieces, db.photos] as unknown as (typeof db.photos)[];
  for (const f of await db.fiches.toArray()) {
    if (await db.dab.get(f.dab_id)) continue;
    if (f.sync !== 'envoye') continue;
    if (Date.now() - Date.parse(f.arrivee_at) < 12 * 3600_000) continue; // DAB peut-être tout juste créé sur le terrain
    let enAttente = false;
    for (const t of enfants) if (await t.where('fiche_id').equals(f.id).filter((x) => x.sync !== 'envoye').count()) enAttente = true;
    if (enAttente) continue;
    await db.transaction('rw', [db.fiches, ...enfants], async () => {
      for (const t of enfants) await t.where('fiche_id').equals(f.id).delete();
      await db.fiches.delete(f.id);
    });
  }
}
