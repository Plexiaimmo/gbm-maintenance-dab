import { beforeEach, expect, test } from 'vitest';
import { db } from './db';
import { creerDemande, demandeOuverte } from './demandes';

beforeEach(async () => { await db.delete(); await db.open(); });

test('une demande de correction est gardée sur la tablette, à envoyer, avec son motif nettoyé', async () => {
  const id = await creerDemande('f1', '  Numéro de série à corriger  ');
  expect(await db.demandes.get(id)).toMatchObject({ fiche_id: 'f1', motif: 'Numéro de série à corriger', sync: 'a_envoyer' });
});
test('une seule demande ouverte par fiche : redemander renvoie la même', async () => {
  const a = await creerDemande('f1', 'ATMeye est actif');
  const b = await creerDemande('f1', 'autre texte');
  expect(b).toBe(a);
  expect(await db.demandes.count()).toBe(1);
  expect((await demandeOuverte('f1'))?.id).toBe(a);
  expect(await demandeOuverte('f2')).toBeUndefined();
});
test('un motif trop court est refusé (l’administrateur doit comprendre quoi corriger)', async () => {
  await expect(creerDemande('f1', ' ok ')).rejects.toThrow(/motif/i);
  expect(await db.demandes.count()).toBe(0);
});
