import { beforeEach, expect, test } from 'vitest';
import { db } from '../local/db';
import { synchroniser } from './synchroniser';
import { FauxClient } from './fauxClient';

const octets = (n: number) => new Uint8Array(n).buffer;

async function jeu(nbPhotos = 3) {
  await db.fiches.put({ id: 'f1', dab_id: 'd1', consultant_id: 'c1', statut: 'brouillon', arrivee_at: '2026-12-01T08:00:00Z',
    identification: {}, systeme: {}, cloture: {}, sans_signature: false, sync: 'a_envoyer' });
  await db.reponses.put({ fiche_id: 'f1', item_id: 'A', valeur: 'OK', sync: 'a_envoyer' });
  await db.etats.put({ fiche_id: 'f1', module: 'PC', etat: 'Bon', sync: 'a_envoyer' });
  for (let i = 1; i <= nbPhotos; i++)
    await db.photos.put({ id: `p${i}`, fiche_id: 'f1', cible: `c${i}`, donnees: octets(10 * i), type: 'image/jpeg',
      prise_at: null, prise_tablette_at: '2026-12-01T08:10:00Z', sync: 'a_envoyer' });
}
const c = () => new FauxClient();
beforeEach(async () => { await db.delete(); await db.open(); });

test('envoi nominal : tout est envoyé, octets locaux libérés', async () => {
  await jeu(); const cl = c();
  const r = await synchroniser(cl as never);
  expect(r).toMatchObject({ restants: 0 });
  expect(cl.lignes.fiches.size).toBe(1);
  expect(cl.lignes.reponses_checklist.size).toBe(1);
  expect(cl.lignes.photos.size).toBe(3);
  expect(cl.objets.get('fiches/f1/p2.jpg')).toBe(20);
  expect((await db.photos.get('p1'))?.donnees).toBeUndefined();
  expect((await db.fiches.get('f1'))?.sync).toBe('envoye');
});

test('coupure sur la 3e photo puis reprise : rien de perdu, rien en double', async () => {
  await jeu(); const cl = c();
  cl.pannes.push((op, cible) => (op === 'upload' && cible.endsWith('p3.jpg') ? { error: { message: 'Failed to fetch' } } : null));
  const r1 = await synchroniser(cl as never);
  expect(r1.restants).toBe(1);
  expect((await db.photos.get('p3'))?.donnees?.byteLength).toBe(30);
  cl.pannes = [];
  const r2 = await synchroniser(cl as never);
  expect(r2.restants).toBe(0);
  expect(cl.lignes.photos.size).toBe(3);
});

test('coupure entre le téléversement et la ligne : relance sans doublon', async () => {
  await jeu(1); const cl = c();
  cl.pannes.push((op, t) => (op === 'upsert' && t === 'photos' ? { error: { message: 'Failed to fetch' } } : null));
  await synchroniser(cl as never);
  expect(cl.objets.size).toBe(1);
  expect((await db.photos.get('p1'))?.donnees).toBeDefined();
  cl.pannes = [];
  await synchroniser(cl as never);
  expect(cl.objets.size).toBe(1);
  expect(cl.lignes.photos.size).toBe(1);
});

test('session expirée : rafraîchie puis nouvel essai ; échec du rafraîchissement : rien marqué envoyé', async () => {
  await jeu(0); const cl = c(); let fois = 0;
  cl.pannes.push((op, t) => (op === 'upsert' && t === 'fiches' && fois++ === 0 ? { error: { message: 'JWT expired', code: 'PGRST301' }, status: 401 } : null));
  expect((await synchroniser(cl as never)).restants).toBe(0);
  expect(cl.appelsRefresh).toBe(1);

  await db.fiches.update('f1', { sync: 'a_envoyer' });
  const cl2 = c(); cl2.refreshOk = false;
  cl2.pannes.push((op) => (op === 'upsert' ? { error: { message: 'JWT expired', code: 'PGRST301' }, status: 401 } : null));
  const r = await synchroniser(cl2 as never);
  expect(r.erreur).toBe('session');
  expect((await db.fiches.get('f1'))?.sync).toBe('a_envoyer');
});

test('deux appels simultanés : un seul envoi', async () => {
  await jeu(1); const cl = c(); let appels = 0;
  cl.pannes.push((op, t) => { if (op === 'upsert' && t === 'fiches') appels++; return null; });
  await Promise.all([synchroniser(cl as never), synchroniser(cl as never)]);
  expect(appels).toBe(1);
});

test('modification pendant l\'envoi : reste à envoyer', async () => {
  await jeu(0); const cl = c();
  cl.pannes.push((op, t) => {
    if (op === 'upsert' && t === 'fiches') void db.fiches.update('f1', { systeme: { logiciel: 'modifié' } });
    return null;
  });
  await synchroniser(cl as never);
  const f = await db.fiches.get('f1');
  expect(f?.systeme.logiciel).toBe('modifié');
  expect(f?.sync).toBe('a_envoyer');
});

test('pièce retirée sur la tablette : supprimée sur le serveur et localement', async () => {
  await jeu(0); const cl = c();
  await db.pieces.put({ id: 'x', fiche_id: 'f1', module: 'PC', pn_libre: 'Ventilateur', quantite: 1, sync: 'a_envoyer' });
  await synchroniser(cl as never);
  expect(cl.lignes.pieces_a_prevoir.has('x')).toBe(true);
  await db.pieces.update('x', { supprimee: true, sync: 'a_envoyer' });
  await synchroniser(cl as never);
  expect(cl.lignes.pieces_a_prevoir.has('x')).toBe(false);
  expect(await db.pieces.get('x')).toBeUndefined();
});

test('DAB ajouté sur la tablette envoyé avant la fiche ; déjà présent = pas d\'erreur', async () => {
  await db.dab.put({ id: 'n1', code: 'NOUVEAU', site_id: null, marque: 'Wincor', modele: 'P', numero_serie: null, ville: 'Brazzaville',
    origine: 'nouveau_a_verifier', cree_par: 'c1', agence_saisie: 'BGFI — Port', sync: 'a_envoyer' });
  const cl = c(); cl.lignes.dab = new Map([['n1', { id: 'n1' }]]);
  const r = await synchroniser(cl as never);
  expect(r.restants).toBe(0);
  expect((await db.dab.get('n1'))?.sync).toBe('envoye');
});

test('statut décidé par l\'admin récupéré : renvoyée avec motif, validée', async () => {
  await jeu(0); await db.fiches.update('f1', { statut: 'terminee', sync: 'envoye' });
  await db.fiches.put({ ...(await db.fiches.get('f1'))!, id: 'f2' });
  const cl = c();
  cl.serveurFiches = [{ id: 'f1', statut: 'renvoyee', motif_renvoi: 'Photo floue' }, { id: 'f2', statut: 'validee', motif_renvoi: null }];
  await synchroniser(cl as never);
  expect(await db.fiches.get('f1')).toMatchObject({ statut: 'renvoyee', motif_renvoi: 'Photo floue' });
  expect((await db.fiches.get('f2'))?.statut).toBe('validee');
});

test('un enregistrement refusé définitivement ne bloque pas les autres', async () => {
  await jeu(2); const cl = c();
  await db.fiches.put({ ...(await db.fiches.get('f1'))!, id: 'f2' });
  await db.reponses.put({ fiche_id: 'f2', item_id: 'A', valeur: 'OK', sync: 'a_envoyer' });
  cl.pannes.push((op, cible) => (op === 'upload' && cible.endsWith('p1.jpg')
    ? { error: { message: 'new row violates row-level security policy', code: '42501' }, status: 403 } : null));
  const r = await synchroniser(cl as never);
  expect(r.erreur).toBeUndefined();
  expect(cl.lignes.reponses_checklist.size).toBe(2);
  expect(cl.objets.has('fiches/f1/p2.jpg')).toBe(true);
  expect((await db.photos.get('p1'))?.sync).toBe('rejete');
  const p1 = await db.photos.get('p1');
  expect(p1?.donnees?.byteLength).toBe(10); // gardée sur la tablette
  expect(r.rejetes).toBe(1);
});

test('fiche validée par l\'admin : ses éléments encore en attente sont mis de côté, pas renvoyés', async () => {
  await jeu(1); await db.fiches.update('f1', { statut: 'terminee', sync: 'envoye' });
  const cl = c(); cl.serveurFiches = [{ id: 'f1', statut: 'validee', motif_renvoi: null }];
  const r = await synchroniser(cl as never);
  expect(cl.lignes.photos?.size ?? 0).toBe(0);
  expect((await db.photos.get('p1'))?.sync).toBe('rejete');
  expect(r.restants).toBe(0);
  // l'administrateur en est averti : rien ne reste coincé en silence sur la tablette
  expect([...(cl.lignes.refus_sync?.values() ?? [])]).toContainEqual({ table_nom: 'photos', cle: 'p1', motif: 'Fiche déjà validée', fiche_id: 'f1' });
});

test('renvoi de l\'admin pendant une modification locale : le renvoi n\'est pas écrasé', async () => {
  await jeu(0); await db.fiches.update('f1', { statut: 'terminee', sync: 'a_envoyer' }); // modifiée après Terminer
  const cl = c(); const fichesEnvoyees: unknown[] = [];
  cl.pannes.push((op, t) => { if (op === 'upsert' && t === 'fiches') fichesEnvoyees.push(t); return null; });
  cl.serveurFiches = [{ id: 'f1', statut: 'renvoyee', motif_renvoi: 'Photo floue' }];
  await synchroniser(cl as never);
  expect(fichesEnvoyees).toEqual([]);
  expect(await db.fiches.get('f1')).toMatchObject({ statut: 'renvoyee', motif_renvoi: 'Photo floue' });
  expect(cl.lignes.reponses_checklist.size).toBe(1); // les réponses partent quand même
});

test('nouveau DAB dont le code est déjà pris par un autre DAB du serveur : numéro suivant, jamais de fusion silencieuse', async () => {
  await db.dab.put({ id: 'local', code: 'BGFI-BZV-CENTRE-1', site_id: null, marque: 'Wincor', modele: 'P', numero_serie: null, ville: 'Brazzaville',
    origine: 'nouveau_a_verifier', cree_par: 'c1', sync: 'a_envoyer' });
  await jeu(0); await db.fiches.update('f1', { dab_id: 'local' });
  const cl = c(); cl.lignes.dab = new Map([['serveur', { id: 'serveur', code: 'BGFI-BZV-CENTRE-1' }]]);
  const r = await synchroniser(cl as never);
  expect(r).toMatchObject({ restants: 0, rejetes: 0 });
  expect((cl.lignes.dab.get('local') as { code: string }).code).toBe('BGFI-BZV-CENTRE-2');
  expect((cl.lignes.fiches.get('f1') as { dab_id: string }).dab_id).toBe('local');
  expect((await db.dab.get('local'))?.code).toBe('BGFI-BZV-CENTRE-2');
});

test('code déjà pris par un doublon fusionné, que la tablette ne voit pas : numéro suivant, jamais « déjà envoyé »', async () => {
  await db.dab.put({ id: 'local', code: 'BGFI-BZV-CENTRE-1', site_id: null, marque: 'Wincor', modele: 'P', numero_serie: null, ville: 'Brazzaville',
    origine: 'nouveau_a_verifier', cree_par: 'c1', sync: 'a_envoyer' });
  await jeu(0); await db.fiches.update('f1', { dab_id: 'local' });
  const cl = c(); cl.lignes.dab = new Map([['serveur', { id: 'serveur', code: 'BGFI-BZV-CENTRE-1', statut: 'fusionne' }]]);
  const r = await synchroniser(cl as never);
  expect(r).toMatchObject({ restants: 0, rejetes: 0 });
  expect((cl.lignes.dab.get('local') as { code: string }).code).toBe('BGFI-BZV-CENTRE-2');
  expect((cl.lignes.fiches.get('f1') as { dab_id: string }).dab_id).toBe('local');
  expect((await db.dab.get('local'))?.code).toBe('BGFI-BZV-CENTRE-2');
});

test('un refus corrigé repart : le motif du refus local n’est jamais envoyé au serveur', async () => {
  await jeu(0); await db.fiches.update('f1', { sync: 'a_envoyer', rejet: 'ancien refus' } as never);
  const cl = c(); let envoye: Record<string, unknown> | undefined;
  cl.pannes.push((op, t) => { if (op === 'upsert' && t === 'fiches') envoye = undefined; return null; });
  await synchroniser(cl as never);
  envoye = cl.lignes.fiches.get('f1');
  expect(envoye).toBeDefined();
  expect('rejet' in envoye!).toBe(false);
  expect((await db.fiches.get('f1'))?.sync).toBe('envoye');
});

test('les refus sont réessayés à l’envoi suivant (sauf ceux d’une fiche déjà validée)', async () => {
  await jeu(2); const cl = c(); let refuser = true;
  cl.pannes.push((op, cible) => (refuser && op === 'upload' && cible.endsWith('p1.jpg')
    ? { error: { message: 'refus', code: '42501' }, status: 403 } : null));
  expect((await synchroniser(cl as never)).rejetes).toBe(1);
  await db.reponses.put({ fiche_id: 'f9', item_id: 'A', valeur: 'OK', sync: 'rejete', rejet: 'Fiche déjà validée' });
  refuser = false;
  const r = await synchroniser(cl as never);
  expect(r.rejetes).toBe(1); // seul l’élément de la fiche validée reste de côté
  expect((await db.photos.get('p1'))?.sync).toBe('envoye');
  expect(cl.objets.has('fiches/f1/p1.jpg')).toBe(true);
});

test('un refus est déclaré au serveur pour l’administrateur, puis retiré quand l’envoi finit par passer', async () => {
  await jeu(1); const cl = c(); let refuser = true;
  cl.pannes.push((op, cible) => (refuser && op === 'upload' && cible.endsWith('p1.jpg') ? { error: { message: 'trop gros', code: '42501' }, status: 403 } : null));
  await synchroniser(cl as never);
  expect([...(cl.lignes.refus_sync?.values() ?? [])]).toEqual([{ table_nom: 'photos', cle: 'p1', motif: 'trop gros', fiche_id: 'f1' }]);
  refuser = false;
  await synchroniser(cl as never);
  expect(cl.lignes.refus_sync.size).toBe(0);
  expect((await db.photos.get('p1'))?.rejet).toBeUndefined();
});

test('fiche refusée par le serveur : ses réponses, états et photos ne sont pas renvoyés en boucle, puis partent dès que la fiche passe', async () => {
  await jeu(3); const cl = c(); let refuser = true; const appels: string[] = [];
  await db.dab.put({ id: 'd1', code: 'X', sync: 'envoye' } as never); // DAB connu de la tablette : la fiche est réessayée
  cl.pannes.push((op, cible) => { appels.push(`${op}:${cible}`); return null; });
  cl.pannes.push((op, cible) => (refuser && op === 'upsert' && cible === 'fiches'
    ? { error: { message: 'violates foreign key constraint "fiches_dab_id_fkey"', code: '23503' }, status: 409 } : null));
  await synchroniser(cl as never);
  await synchroniser(cl as never); await synchroniser(cl as never);
  const enfants = appels.filter((a) => /reponses_checklist|etats_modules|^upload|^upsert:photos/.test(a));
  expect(enfants).toEqual([]);              // aucun appel pour les enfants d'une fiche refusée, malgré trois envois
  expect((await db.fiches.get('f1'))?.sync).toBe('rejete');
  expect((await db.photos.get('p1'))?.donnees?.byteLength).toBe(10); // octets gardés sur la tablette
  expect([...(cl.lignes.refus_sync?.values() ?? [])].map((r) => r.table_nom)).toEqual(['fiches']); // un seul refus déclaré
  refuser = false;
  const r = await synchroniser(cl as never);
  expect(r).toMatchObject({ restants: 0, rejetes: 0 });
  expect(cl.lignes.photos.size).toBe(3);
  expect(cl.lignes.reponses_checklist.size).toBe(1);
});

test('fiche refusée parce que son DAB a été supprimé du serveur (et absent de la tablette) : plus réessayée à chaque envoi', async () => {
  await jeu(0); const cl = c(); const appels: string[] = [];
  cl.pannes.push((op, cible) => { appels.push(`${op}:${cible}`); return null; });
  cl.pannes.push((op, cible) => (op === 'upsert' && cible === 'fiches'
    ? { error: { message: 'insert or update on table "fiches" violates foreign key constraint "fiches_dab_id_fkey"', code: '23503' }, status: 409 } : null));
  await synchroniser(cl as never);
  appels.length = 0;
  await synchroniser(cl as never); await synchroniser(cl as never);
  expect(appels.filter((a) => a === 'upsert:fiches')).toEqual([]);
  expect((await db.fiches.get('f1'))?.sync).toBe('rejete');
  // le DAB revient dans la liste (rétabli par l'administrateur) : la fiche repart
  await db.dab.put({ id: 'd1', code: 'X', sync: 'envoye' } as never);
  await synchroniser(cl as never);
  expect(appels.filter((a) => a === 'upsert:fiches')).toHaveLength(1);
});

test('fiche connue du serveur mais mise à jour refusée pour une autre raison : ses réponses et photos partent quand même', async () => {
  await jeu(2); const cl = c();
  await db.dab.put({ id: 'd1', code: 'X', sync: 'envoye' } as never);
  cl.pannes.push((op, cible) => (op === 'upsert' && cible === 'fiches'
    ? { error: { message: 'new row for relation "fiches" violates check constraint', code: '23514' }, status: 400 } : null));
  await synchroniser(cl as never);
  expect((await db.fiches.get('f1'))?.sync).toBe('rejete');
  expect(cl.lignes.reponses_checklist.size).toBe(1);   // le serveur les aurait acceptées : elles ne restent pas bloquées sur la tablette
  expect(cl.lignes.photos.size).toBe(2);
});

test('éléments mis de côté : une saisie faite entre-temps n’est pas écrasée par l’ancienne version', async () => {
  const { ecrireSiToujours } = await import('./synchroniser');
  await db.reponses.put({ fiche_id: 'f1', item_id: 'A', valeur: 'OK', sync: 'rejete', rejet: 'x' });
  const ancien = (await db.reponses.get(['f1', 'A']))!;
  await db.reponses.put({ ...ancien, valeur: 'NOK', sync: 'a_envoyer' });           // saisie du consultant
  await ecrireSiToujours(db.reponses as never, ['f1', 'A'], 'rejete', { sync: 'a_envoyer' }); // le réessai ne doit pas toucher
  expect(await db.reponses.get(['f1', 'A'])).toMatchObject({ valeur: 'NOK', sync: 'a_envoyer' });
  await db.reponses.put({ ...ancien, sync: 'rejete', rejet: 'x' });
  await ecrireSiToujours(db.reponses as never, ['f1', 'A'], 'rejete', { sync: 'a_envoyer' });
  expect(await db.reponses.get(['f1', 'A'])).toMatchObject({ valeur: 'OK', sync: 'a_envoyer' });
});

test('une demande de correction est envoyée au serveur', async () => {
  await db.demandes.put({ id: 'dm1', fiche_id: 'f1', motif: 'Numéro de série à corriger', at: '2026-12-15T13:00:00Z', sync: 'a_envoyer' });
  const cl = c();
  const r = await synchroniser(cl as never);
  expect(r).toMatchObject({ restants: 0, rejetes: 0 });
  expect(cl.lignes.demandes_fiche.get('dm1')).toMatchObject({ fiche_id: 'f1', motif: 'Numéro de série à corriger' });
  expect((await db.demandes.get('dm1'))?.sync).toBe('envoye');
});

test('une fiche validée rouverte par l\'admin redevient modifiable sur la tablette, et la demande est close', async () => {
  await jeu(0); await db.fiches.update('f1', { statut: 'validee', sync: 'envoye' });
  await db.demandes.put({ id: 'dm1', fiche_id: 'f1', motif: 'Numéro de série à corriger', at: '2026-12-15T13:00:00Z', sync: 'envoye' });
  const cl = c(); cl.serveurFiches = [{ id: 'f1', statut: 'renvoyee', motif_renvoi: 'Corrigez le numéro de série' }];
  await synchroniser(cl as never);
  expect(await db.fiches.get('f1')).toMatchObject({ statut: 'renvoyee', motif_renvoi: 'Corrigez le numéro de série' });
  expect(await db.demandes.count()).toBe(0);
});

test('une fiche supprimée du serveur par l\'admin et déjà envoyée est retirée de la tablette, avec ses éléments', async () => {
  await jeu(1); await db.fiches.update('f1', { statut: 'brouillon', sync: 'envoye' });
  await db.reponses.toCollection().modify({ sync: 'envoye' }); await db.etats.toCollection().modify({ sync: 'envoye' }); await db.photos.toCollection().modify({ sync: 'envoye' });
  const cl = c(); cl.serveurFiches = [{ id: 'autre', statut: 'validee', motif_renvoi: null }]; cl.fichesSupprimees = ['f1'];
  await synchroniser(cl as never);
  expect(await db.fiches.get('f1')).toBeUndefined();
  expect(await db.reponses.where('fiche_id').equals('f1').count()).toBe(0);
});
test('une fiche pas encore envoyée n\'est jamais retirée, même absente du serveur', async () => {
  await jeu(1); await db.fiches.update('f1', { sync: 'a_envoyer' });
  const cl = c(); cl.serveurFiches = [{ id: 'autre', statut: 'validee', motif_renvoi: null }];
  cl.pannes.push(() => ({ error: { message: 'Failed to fetch' }, status: 0 }));
  await synchroniser(cl as never);
  expect(await db.fiches.get('f1')).toBeDefined();
});

test('une fiche supprimée par l\'admin puis retouchée sur la tablette n\'est pas recréée : la tablette la retire avec ses éléments', async () => {
  await jeu(1); await db.fiches.update('f1', { statut: 'terminee', sync: 'a_envoyer' });
  await db.reponses.toCollection().modify({ sync: 'envoye' }); await db.photos.toCollection().modify({ sync: 'rejete', rejet: 'foreign key' });
  const cl = c();
  cl.pannes.push((op, t) => (op === 'upsert' && t === 'fiches' ? { error: { message: 'FICHE_SUPPRIMEE', code: 'P0001' }, status: 400 } : null));
  const r = await synchroniser(cl as never);
  expect(await db.fiches.get('f1')).toBeUndefined();
  expect(await db.reponses.count() + await db.etats.count() + await db.photos.count()).toBe(0);
  expect(r).toMatchObject({ restants: 0, rejetes: 0 });
  expect(cl.lignes.refus_sync?.size ?? 0).toBe(0);
});

test('connecté avec un autre compte, la tablette ne retire jamais les fiches de l\'autre consultant', async () => {
  await jeu(1); await db.fiches.update('f1', { consultant_id: 'autre-consultant', statut: 'validee', sync: 'envoye' });
  await db.reponses.toCollection().modify({ sync: 'envoye' }); await db.etats.toCollection().modify({ sync: 'envoye' }); await db.photos.toCollection().modify({ sync: 'envoye' });
  const cl = c(); cl.serveurFiches = [];
  await synchroniser(cl as never);
  expect(await db.fiches.get('f1')).toBeDefined();
});

test('accès coupé (compte désactivé, tablette déclarée perdue) : la base ne montre plus rien, la tablette ne retire rien', async () => {
  await jeu(1); await db.fiches.update('f1', { statut: 'brouillon', sync: 'envoye' });
  await db.reponses.toCollection().modify({ sync: 'envoye' }); await db.etats.toCollection().modify({ sync: 'envoye' }); await db.photos.toCollection().modify({ sync: 'envoye' });
  const cl = c(); cl.serveurFiches = [];
  await synchroniser(cl as never); expect(await db.fiches.get('f1')).toBeDefined();
  cl.pannes.push((op) => (op === 'rpc' ? { error: { message: 'function not found', code: 'PGRST202' }, status: 404 } : null)); // base pas encore à jour
  await synchroniser(cl as never); expect(await db.fiches.get('f1')).toBeDefined();
});
