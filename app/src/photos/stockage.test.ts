import { beforeEach, expect, test } from 'vitest';
import { db } from '../local/db';
import { enregistrerPhoto } from './stockage';

const outils = { lireHeure: async () => null, compresser: async (f: Blob) => f };
beforeEach(async () => {
  await db.delete(); await db.open();
  await db.fiches.put({ id: 'f1', dab_id: 'd1', statut: 'brouillon', sync: 'envoye' } as never);
});

test('reprendre une photo remplace la précédente et la remet à envoyer', async () => {
  const id1 = await enregistrerPhoto('f1', 'plaque', new Blob(['a']), outils);
  await db.photos.update(id1, { sync: 'envoye', televersee: true });
  const id2 = await enregistrerPhoto('f1', 'plaque', new Blob(['bb']), outils);
  expect(id2).toBe(id1);
  const p = await db.photos.get(id1);
  expect(await db.photos.count()).toBe(1);
  expect(p?.sync).toBe('a_envoyer');
  expect(p?.televersee).toBe(false);
  expect(p?.donnees?.byteLength).toBe(2);
});

test('une photo compte comme une modification de la fiche, et rien ne s’écrit sur une fiche validée', async () => {
  await enregistrerPhoto('f1', 'plaque', new Blob(['a']), outils);
  expect((await db.fiches.get('f1'))?.sync).toBe('a_envoyer');
  await db.fiches.update('f1', { statut: 'validee' });
  await expect(enregistrerPhoto('f1', 'ticket', new Blob(['b']), outils)).rejects.toThrow(/validée/);
  expect(await db.photos.where({ fiche_id: 'f1', cible: 'ticket' }).count()).toBe(0);
});
