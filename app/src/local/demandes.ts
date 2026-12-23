import { db } from './db';
import type { Demande } from '../domaine/types';

export const MOTIF_MIN = 8;

/** La demande de correction encore ouverte (non envoyée ou pas encore traitée) pour cette fiche. */
export async function demandeOuverte(ficheId: string): Promise<Demande | undefined> {
  const l = await db.demandes.where('fiche_id').equals(ficheId).toArray();
  return l.sort((a, b) => b.at.localeCompare(a.at))[0];
}

/** Demande à l'administrateur de rouvrir une fiche validée. Une seule demande à la fois par fiche : redemander renvoie la même. */
export async function creerDemande(ficheId: string, motif: string, maintenant: () => Date = () => new Date()): Promise<string> {
  const m = motif.trim();
  if (m.length < MOTIF_MIN) throw new Error(`Le motif est obligatoire : dites en une phrase ce qu'il faut corriger.`);
  const deja = await demandeOuverte(ficheId);
  if (deja) return deja.id;
  const id = crypto.randomUUID();
  await db.demandes.put({ id, fiche_id: ficheId, motif: m, at: maintenant().toISOString(), sync: 'a_envoyer' });
  return id;
}
