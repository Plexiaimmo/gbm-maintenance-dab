export type Priorite = 'critique' | 'haute' | 'normale' | 'basse';
export type StatutAppel = 'recu' | 'pris' | 'en_cours' | 'en_attente' | 'resolu' | 'cloture' | 'resolu_distance' | 'hors_gbm' | 'sans_suite' | 'annule';
export interface Appel {
  id: string; reference?: string; dab_id: string; dab_code: string; banque_code: string | null; agence: string | null; ville: string | null;
  identifiant_banque?: string | null; symptome: string; description: string | null; priorite: Priorite; a_l_arret: boolean; statut: StatutAppel;
  technicien_id: string | null; appele_at: string; couverture?: string; reprise_de?: string | null; attente_motif?: string | null;
  echeance_arrivee?: string | null; echeance_remise?: string | null; premiere_arrivee_at?: string | null; appelant?: string | null; ref_banque?: string | null;
  /** Geste fait sur la tablette, pas encore confirmé par le serveur. */
  local?: boolean;
}
export type StatutInter = 'en_route' | 'sur_site' | 'terminee' | 'validee' | 'renvoyee' | 'annulee';
export type Resultat = 'repare' | 'attente' | 'hors_gbm' | 'non_repare' | 'fait';
export interface LignePiece {
  id: string; pose_pn?: string; pose_sn?: string; pose_quantite?: number; source?: 'stock' | 'autre_dab'; source_dab_id?: string | null;
  retrait_pn?: string; retrait_sn?: string; retrait_illisible?: boolean; motif_non_retour?: string; applique_at?: string | null; anomalie?: string | null;
}
export interface Reponse { item_id: string; valeur: 'OK' | 'NOK' | 'NA'; commentaire?: string | null }
export interface Intervention {
  id: string; type: 'curatif' | 'preventif'; appel_id: string | null; liee_a?: string | null; dab_id: string; technicien_id: string; accompagnants: string[];
  statut: StatutInter; parti_at?: string | null; arrivee_at?: string | null; arrivee_lat?: number | null; arrivee_lng?: number | null; arrivee_precision?: number | null; gps_motif?: string | null;
  fraude: { lecteur?: boolean; camera?: boolean; clavier?: boolean; capot?: boolean; suspect?: boolean };
  coffre: { ouvert?: boolean; temoin?: string; fonction?: string; sans_temoin?: string };
  identification: { numero_serie?: string; modele?: string; identifiant_banque?: string };
  diagnostic: { symptome?: string; module?: string; code?: string; cause?: string; observation?: string };
  travaux: { remedes?: string[]; logiciel?: string; compteur_transactions?: string; compteur_billets?: string; observation?: string };
  modules: Record<string, 'Bon' | 'Use' | 'A_remplacer' | 'Absent'>;
  resultat?: Resultat | null; resultat_motif?: string | null; test_ok?: boolean | null;
  cloture: { nom?: string; fonction?: string; motif_absence?: string };
  termine_at?: string | null; motif_renvoi?: string | null; motif_annulation?: string | null; revision: number;
  /** Dernière révision confirmée par le serveur : dit au serveur si une autre tablette a écrit entre-temps. */
  base?: number;
  reponses: Reponse[]; pieces: LignePiece[];
  sync: 'a_envoyer' | 'envoye' | 'refuse'; refus?: string;
}
export interface PhotoInter {
  id: string; intervention_id: string; cible: string; donnees?: ArrayBuffer; type: string; prise_at: string | null; prise_tablette_at: string;
  sync: 'a_envoyer' | 'envoye' | 'refuse'; refus?: string;
}
/** Geste unique à rejouer sur le serveur, dans l'ordre où il a été fait. */
export interface Geste { seq?: number; fonction: string; args: Record<string, unknown>; objet: string; at: string; refus?: string; /** Auteur : une tablette partagée n'envoie jamais le travail d'un collègue sous un autre nom. */ par: string }
export interface ElementListe { type: string; code: string; libelle: string; ordre: number; actif: boolean }
export interface PieceSerie { id: string; pn: string; sn: string; statut: string; etat: string; depuis: string; a_regulariser: string | null; technicien_id: string | null }
export interface Quantite { pn: string; quantite: number }
export interface Demande { id: string; pn: string | null; designation: string | null; quantite: number; statut: string; motif: string | null; demande_at: string }
export interface Preventif { dab_id: string; dab_code: string; ville: string | null; agence: string | null; banque_code: string; frequence: string; periode: string; periode_fin: string; date_prevue: string | null; technicien_id: string | null; etat: string }
export interface Personne { id: string; nom: string; roles: string[]; actif: boolean }
export interface Notification { id: number; type: string; titre: string; texte: string | null; appel_id: string | null; intervention_id: string | null; at: string; lu_at: string | null }
