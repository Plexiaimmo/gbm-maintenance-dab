import Dexie, { type Table } from 'dexie';
import type { Appel, Demande, ElementListe, Geste, Intervention, Notification, Personne, PhotoInter, PieceSerie, Preventif, Quantite } from './types';

/** Base locale du technicien, séparée de celle du relevé (« gbm-releve ») : les fiches du consultant ne sont jamais touchées. */
export class BaseTechnicien extends Dexie {
  appels!: Table<Appel, string>;
  interventions!: Table<Intervention, string>;
  photos!: Table<PhotoInter, string>;
  gestes!: Table<Geste, number>;
  listes!: Table<ElementListe, [string, string]>;
  pieces!: Table<PieceSerie, string>;
  quantites!: Table<Quantite, string>;
  demandes!: Table<Demande, string>;
  preventifs!: Table<Preventif, string>;
  personnes!: Table<Personne, string>;
  notifications!: Table<Notification, number>;
  constructor() {
    super('gbm-technicien');
    this.version(1).stores({
      appels: 'id, statut, dab_id', interventions: 'id, sync, appel_id, dab_id, statut', photos: 'id, sync, intervention_id, [intervention_id+cible]',
      gestes: '++seq, objet', listes: '[type+code], type', pieces: 'id, statut', quantites: 'pn', demandes: 'id', preventifs: 'dab_id, etat', personnes: 'id', notifications: 'id',
    });
  }
}
export const base = new BaseTechnicien();
