import { synthese } from './synthese';
import { alertesSecurite, ETATS_CAMERA, ETATS_IMAGE, ETATS_LICENCE } from '../domaine/securite';
import { derogations } from '../domaine/completude';
import * as XLSX from 'xlsx';

type Obj = Record<string, unknown>;
export interface ExportDonnees {
  fiches: (Obj & { id: string; dab_code: string; banque: string; agence: string; ville: string | null; statut: string;
    arrivee_at: string; depart_at?: string | null; nouveau?: boolean; douteux: boolean; raisons: string[]; sans_signature: boolean;
    identification: Obj; systeme: Obj; cloture: Obj; sn_base?: string | null; modele_base?: string | null })[];
  reponses: { fiche_id: string; item_id: string; libelle: string; valeur: string; commentaire?: string | null }[];
  etats: { fiche_id: string; module: string; etat: string; commentaire?: string | null }[];
  pieces: { fiche_id: string; module: string; pn: string | null; pn_libre: string | null; quantite: number }[];
  articles: { pn: string; designation: string | null }[];
  /** Points de contrôle (pour reconnaître les N/A sur un point obligatoire). */
  items?: { id: string; libelle: string; obligatoire: boolean; photo_requise?: boolean; commentaire_requis?: boolean; modele?: string; actif?: boolean; module?: string | null; ordre?: number }[];
  /** Photos reçues par le serveur (pour repérer un envoi incomplet). */
  photos?: { fiche_id: string; cible: string }[];
  /** Tous les DAB de la base, pour repérer un n° de série déjà connu ailleurs. */
  dabsBase?: { code: string; numero_serie: string | null }[];
}

const date = (s?: string | null) => (s ? new Date(s) : null);

export const CORRECTIONS: [string, string][] = [['ville', 'Ville'], ['marque', 'Marque'], ['code_affiche', 'Code affiché'], ['banque', 'Banque'], ['agence', 'Agence']];
/** Corrections de la liste relevées sur place, en une phrase lisible ; vide si la liste est juste. */
export const correctionsProposees = (id: Obj) =>
  CORRECTIONS.filter(([k]) => String(id[k] ?? '').trim()).map(([k, l]) => `${l} : ${String(id[k]).trim()}`).join(' ; ');

export function construireClasseur(d: ExportDonnees): XLSX.WorkBook {
  const code = (id: string) => d.fiches.find((f) => f.id === id)?.dab_code ?? id;
  const feuille = (lignes: Obj[]) => XLSX.utils.json_to_sheet(lignes, { cellDates: true });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, feuille(d.fiches.map((f) => ({
    DAB: f.dab_code, 'Nouveau DAB': f.nouveau ? 'OUI' : '', Banque: f.banque, Agence: f.agence, Ville: f.ville, Statut: f.statut,
    Douteux: f.douteux ? 'OUI' : '', Raisons: f.raisons.join(' · '), 'Sans signature': f.sans_signature ? 'OUI' : '',
    'Arrivée': date(f.arrivee_at), 'Départ': date(f.depart_at),
    'Durée (min)': f.depart_at ? Math.round((Date.parse(f.depart_at) - Date.parse(f.arrivee_at)) / 60000) : null,
    'SN relevé': f.identification.numero_serie ?? '', 'Modèle relevé': f.identification.modele ?? '',
    'Corrections proposées': correctionsProposees(f.identification), 'Autre remarque': f.identification.corrections ?? '',
    Exceptions: derogations({ fiche: f, reponses: d.reponses.filter((r) => r.fiche_id === f.id) } as never,
      (d.items ?? []).map((i) => ({ ...i, actif: true })) as never).join(' · '),
  }))), 'Fiches');
  XLSX.utils.book_append_sheet(wb, feuille(d.reponses.map((r) => ({ DAB: code(r.fiche_id), Point: r.item_id, 'Libellé': r.libelle,
    'Réponse': r.valeur, Commentaire: r.commentaire ?? '' }))), 'Preventif');
  XLSX.utils.book_append_sheet(wb, feuille(d.etats.map((e) => ({ DAB: code(e.fiche_id), Module: e.module, 'État': e.etat,
    Commentaire: e.commentaire ?? '' }))), 'Mecanique');
  XLSX.utils.book_append_sheet(wb, feuille(d.fiches.map((f) => {
    const { licences, ...reste } = f.systeme as Record<string, unknown> & { licences?: Record<string, string> };
    const nom = (l: [string, string][], v: unknown) => (v ? l.find(([k]) => k === v)?.[1] ?? String(v) : '');
    return { DAB: f.dab_code, ...reste,
      Antivirus: nom(ETATS_LICENCE, licences?.antivirus), ATMeye: nom(ETATS_LICENCE, licences?.atmeye), 'Vynamic View': nom(ETATS_LICENCE, licences?.vynamic_view),
      'Image système': nom(ETATS_IMAGE, reste.image_systeme), 'Caméra': nom(ETATS_CAMERA, reste.camera),
      'À traiter (logiciels, image, caméra)': alertesSecurite(f.systeme as never).join(' · ') };
  })), 'Systeme');
  XLSX.utils.book_append_sheet(wb, feuille(d.fiches.map((f) => ({ DAB: f.dab_code, ...f.cloture }))), 'Cloture');
  // mêmes règles que « À signaler » : la dernière fiche rendue de chaque DAB, hors fiches ouvertes par erreur
  XLSX.utils.book_append_sheet(wb, feuille(synthese(d).pieces.map((p) => ({ PN: p.pn ?? '(saisie libre)', 'Désignation': p.designation,
    'Quantité totale': p.quantite, 'Nombre de DAB': p.dabs.length }))), 'Pieces_a_prevoir');
  return wb;
}
