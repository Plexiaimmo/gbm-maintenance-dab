import { beforeEach, expect, test } from 'vitest';
import { db } from './db';
import { chargerFicheComplete, creerFiche, majFiche, majPartie, repondre, terminerFiche } from './fiches';
import { MODULES, type ChecklistItem } from '../domaine/types';
import { enregistrerPhoto } from '../photos/stockage';

const ITEMS: ChecklistItem[] = [{ id: 'A', ordre: 1, libelle: 'A', module: 'PC', consigne: '', obligatoire: true,
  modele: 'Tous', photo_requise: false, commentaire_requis: false, actif: true }];
const arrivee = { at: '2026-12-01T08:00:00.000Z', lat: -4.26, lng: 15.24 };
const depart = async () => ({ at: '2026-12-01T10:05:00.000Z', lat: -4.2601, lng: 15.2401 });

beforeEach(async () => {
  await db.delete(); await db.open();
  await db.dab.put({ id: 'd1', code: 'X', site_id: null, marque: 'Wincor', modele: 'ProCash 280', numero_serie: 'SN9', ville: 'Brazzaville', origine: 'reference' });
});

async function remplir(id: string) {
  await majFiche(id, {
    systeme: { version_windows: '10', logiciel: 'P', logiciel_version: '1', heure_correcte: true, espace_disque_go: '5', test_interne: 'OK', antiskimming: false,
      licences: { antivirus: 'actif', atmeye: 'actif', vynamic_view: 'actif' }, image_systeme: 'sauvegardee', camera: 'ok' },
    cloture: { tension_phase_neutre: '230', tension_neutre_terre: '1', gestionnaire_nom: 'G' },
  });
  await majPartie(id, 'identification', { liste_juste: true });
  await repondre(id, 'A', 'OK');
  for (const m of MODULES) await db.etats.put({ fiche_id: id, module: m, etat: 'Bon', sync: 'a_envoyer' });
  for (const cible of ['plaque', 'journal', 'ticket', 'multimetre', 'signature'])
    await db.photos.put({ id: cible, fiche_id: id, cible, prise_at: null, prise_tablette_at: arrivee.at, sync: 'a_envoyer' });
}

test('creerFiche : brouillon avec arrivée et identification préremplie depuis le DAB', async () => {
  const id = await creerFiche('d1', 'c1', arrivee);
  const f = await db.fiches.get(id);
  expect(f).toMatchObject({ statut: 'brouillon', arrivee_at: arrivee.at, arrivee_lat: -4.26, sync: 'a_envoyer',
    identification: { modele: 'ProCash 280', numero_serie: 'SN9' } });
});

test('terminerFiche refuse une fiche incomplète', async () => {
  const id = await creerFiche('d1', 'c1', arrivee);
  const manques = await terminerFiche(id, ITEMS, depart);
  expect(manques.length).toBeGreaterThan(0);
  expect((await db.fiches.get(id))?.statut).toBe('brouillon');
});

test('terminerFiche accepte une fiche complète et pose le départ', async () => {
  const id = await creerFiche('d1', 'c1', arrivee);
  await remplir(id);
  expect(await terminerFiche(id, ITEMS, depart)).toEqual([]);
  expect(await db.fiches.get(id)).toMatchObject({ statut: 'terminee', depart_at: '2026-12-01T10:05:00.000Z', depart_lat: -4.2601, sans_signature: false });
});

test('modifier après Terminer : remis à envoyer, statut inchangé', async () => {
  const id = await creerFiche('d1', 'c1', arrivee);
  await remplir(id);
  await terminerFiche(id, ITEMS, depart);
  await db.fiches.update(id, { sync: 'envoye' });
  await repondre(id, 'A', 'NOK', 'courroie');
  const f = await db.fiches.get(id);
  expect(f?.statut).toBe('terminee');
  expect(f?.sync).toBe('a_envoyer');
  expect((await chargerFicheComplete(id)).reponses[0]).toMatchObject({ valeur: 'NOK', commentaire: 'courroie', sync: 'a_envoyer' });
});

test('fiche renvoyée : repasse en brouillon à la première modification', async () => {
  const id = await creerFiche('d1', 'c1', arrivee);
  await db.fiches.update(id, { statut: 'renvoyee', sync: 'envoye' });
  await majFiche(id, { identification: { modele: 'ProCash 280', numero_serie: 'SN10' } });
  expect((await db.fiches.get(id))?.statut).toBe('brouillon');
});

test('saisies rapides sur deux champs d\'une même partie : aucune ne s\'efface (fusion dans la base, pas depuis l\'écran)', async () => {
  const id = await creerFiche('d1', 'c1', arrivee);
  await Promise.all([
    majPartie(id, 'systeme', { logiciel_version: '3.3.1' }),
    majPartie(id, 'systeme', { espace_disque_go: '42' }),
    majPartie(id, 'cloture', { gestionnaire_nom: 'G' }),
    majPartie(id, 'cloture', { tension_phase_neutre: '228' }),
  ]);
  const f = await db.fiches.get(id);
  expect(f?.systeme).toMatchObject({ logiciel_version: '3.3.1', espace_disque_go: '42' });
  expect(f?.cloture).toMatchObject({ gestionnaire_nom: 'G', tension_phase_neutre: '228' });
});

test('un modèle « À vérifier » dans la base n’est pas recopié : le consultant doit le relever', async () => {
  await db.dab.put({ id: 'd2', code: 'Y', site_id: null, marque: null, modele: 'À vérifier', numero_serie: null, ville: 'Mossaka', origine: 'nouveau_a_verifier' } as never);
  const id = await creerFiche('d2', 'c1', arrivee);
  expect((await db.fiches.get(id))?.identification.modele).toBe('');
});

test('un DAB que le consultant vient d’ajouter n’a pas de « fiche juste ? » à confirmer', async () => {
  await db.dab.put({ id: 'd3', code: 'Z', site_id: null, marque: 'Wincor', modele: 'P', numero_serie: null, ville: 'Brazzaville', origine: 'nouveau_a_verifier' } as never);
  expect((await db.fiches.get(await creerFiche('d3', 'c1', arrivee)))?.identification.liste_juste).toBe(true);
  expect((await db.fiches.get(await creerFiche('d1', 'c1', arrivee)))?.identification.liste_juste).toBeUndefined();
});

test('fiche renvoyée où seule une photo est reprise : « Terminer » la remet bien « terminée », avec l’heure de départ d’origine', async () => {
  const id = await creerFiche('d1', 'c1', arrivee); await remplir(id);
  expect(await terminerFiche(id, ITEMS, depart)).toEqual([]);
  await db.fiches.update(id, { statut: 'renvoyee', motif_renvoi: 'Photo de la plaque floue', sync: 'envoye' });
  await enregistrerPhoto(id, 'plaque', new Blob(['x']), { lireHeure: async () => null, compresser: async (b) => b });
  const f1 = await db.fiches.get(id);
  expect(f1?.statut).toBe('brouillon'); // la reprise est visible dès la nouvelle photo
  expect(f1?.sync).toBe('a_envoyer');
  expect(await terminerFiche(id, ITEMS, async () => ({ at: '2026-12-03T15:00:00.000Z', lat: -4.2, lng: 15.2 }))).toEqual([]);
  const f2 = await db.fiches.get(id);
  expect(f2?.statut).toBe('terminee');
  expect(f2?.depart_at).toBe('2026-12-01T10:05:00.000Z'); // la visite d'origine n'est pas allongée de deux jours
});

test('rattraperGps : complète une fiche arrivée sans GPS, avec l’heure réelle de la position', async () => {
  const { rattraperGps } = await import('./fiches');
  const id = await creerFiche('d1', 'c1', { at: arrivee.at, gps_motif: 'indisponible' });
  await db.fiches.update(id, { sync: 'envoye' });
  expect(await rattraperGps(id, { lat: -4.27, lng: 15.28, precision: 30, at: '2026-12-01T08:09:00.000Z' })).toBe(true);
  expect(await db.fiches.get(id)).toMatchObject({ arrivee_at: arrivee.at, arrivee_lat: -4.27, arrivee_lng: 15.28, arrivee_precision: 30,
    arrivee_gps_at: '2026-12-01T08:09:00.000Z', gps_motif: null, sync: 'a_envoyer', statut: 'brouillon' });
});

test('rattraperGps : ne touche ni une fiche qui a déjà sa position, ni une fiche terminée ou renvoyée', async () => {
  const { rattraperGps } = await import('./fiches');
  const pos = { lat: -4.27, lng: 15.28, precision: 30, at: '2026-12-01T08:09:00.000Z' };
  const avecGps = await creerFiche('d1', 'c1', arrivee);
  expect(await rattraperGps(avecGps, pos)).toBe(false);
  expect((await db.fiches.get(avecGps))?.arrivee_lat).toBe(-4.26);
  for (const statut of ['terminee', 'renvoyee', 'validee'] as const) {
    const id = await creerFiche('d1', 'c1', { at: arrivee.at, gps_motif: 'indisponible' });
    await db.fiches.update(id, { statut, sync: 'envoye' });
    expect(await rattraperGps(id, pos)).toBe(false);
    expect(await db.fiches.get(id)).toMatchObject({ statut, arrivee_lat: null, sync: 'envoye' });
  }
});

test('rattraperGps : refuse une fiche renvoyée puis reprise, ou déjà partie, ou une position tardive', async () => {
  const { rattraperGps } = await import('./fiches');
  const pos = { lat: -4.27, lng: 15.28, precision: 30, at: '2026-12-01T08:09:00.000Z' };
  const reprise = await creerFiche('d1', 'c1', { at: arrivee.at, gps_motif: 'indisponible' });
  await db.fiches.update(reprise, { statut: 'brouillon', motif_renvoi: 'photo floue', sync: 'envoye' });
  expect(await rattraperGps(reprise, pos)).toBe(false);
  const partie = await creerFiche('d1', 'c1', { at: arrivee.at, gps_motif: 'indisponible' });
  await db.fiches.update(partie, { depart_at: '2026-12-01T10:00:00.000Z', sync: 'envoye' });
  expect(await rattraperGps(partie, pos)).toBe(false);
  const tardive = await creerFiche('d1', 'c1', { at: arrivee.at, gps_motif: 'indisponible' });
  expect(await rattraperGps(tardive, { ...pos, at: '2026-12-02T08:00:00.000Z' })).toBe(false);
  expect(await db.fiches.get(tardive)).toMatchObject({ arrivee_lat: null });
});
