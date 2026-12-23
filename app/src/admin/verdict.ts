import { derogations, elementsManquants } from '../domaine/completude';
import { alertesSecurite } from '../domaine/securite';
import { CORRECTIONS } from './export';
import { baseConnue, precise } from './synthese';
import { estInfo } from './suivi';

const pareil = (a: unknown, b: unknown) => String(a ?? '').trim().toLowerCase().replace(/\s+/g, ' ') === String(b ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

type Obj = Record<string, any>;
/** Ce que l'administrateur doit regarder avant de valider une fiche ; « conforme » s'il n'y a rien. */
export function verdictFiche(e: { fiche: Obj; dab: Obj; signal?: { douteux: boolean; raisons: string[] } | null; reponses: Obj[]; items: Obj[]; doublon?: string }) {
  const id = e.fiche.identification ?? {};
  const sn = (v: unknown) => String(v ?? '').replace(/\s/g, '').toUpperCase();
  const enBase: Record<string, unknown> = { ville: e.dab.ville, agence: e.dab.sites?.nom, banque: e.dab.sites?.banques?.code, code_affiche: e.dab.code_banque, marque: e.dab.marque };
  const points = [
    // un doublon d'abord : mettre la base à jour écrirait le même n° de série sur deux DAB
    ...(e.doublon ? [`Même n° de série que ${e.doublon} : doublon probable. Validez sans toucher au DAB tant que ce n’est pas tranché.`] : []),
    ...(e.signal?.douteux ? e.signal.raisons.filter((r) => !estInfo(r)) : []),
    ...derogations({ fiche: e.fiche, reponses: e.reponses } as never, e.items as never),
    ...alertesSecurite(e.fiche.systeme ?? {}),
    // une base vide (ou « à vérifier ») que le terrain complète n'est pas un point à trancher ; une valeur identique non plus
    ...(sn(id.numero_serie) && sn(e.dab.numero_serie) && sn(id.numero_serie) !== sn(e.dab.numero_serie) ? [`N° de série : ${e.dab.numero_serie} → ${sn(id.numero_serie)}`] : []),
    ...(String(id.modele ?? '').trim() && baseConnue(e.dab.modele) && !precise(id.modele, e.dab.modele) ? [`Modèle : ${e.dab.modele} → ${String(id.modele).trim()}`] : []),
    // seules les contradictions avec une base connue sont à trancher ; le reste complète la base
    ...CORRECTIONS.filter(([k]) => String(id[k] ?? '').trim() && baseConnue(enBase[k]) && !pareil(id[k], enBase[k]))
      .map(([k, l]) => `${l} : ${String(enBase[k]).trim()} → ${String(id[k]).trim()}`),
    ...(e.fiche.sans_signature ? ['Sans signature du gestionnaire'] : []),
  ];
  return { conforme: points.length === 0, points, ...(e.doublon ? { doublon: e.doublon } : {}) };
}

/** Ce qui manque sur la copie du SERVEUR, avec les règles de la tablette : non vide = la tablette n'a pas encore tout envoyé
 *  (ou une saisie s'est perdue). Une fiche dans cet état ne doit pas être validée. */
export function envoiIncomplet(d: { fiche: Obj; reponses: Obj[]; etats: Obj[]; pieces: Obj[]; photos: { cible: string }[]; items: Obj[] }): string[] {
  const items = d.items.filter((i) => i.actif !== false && (!i.modele || i.modele === 'Tous' || i.modele === 'Wincor'));
  const fc = {
    fiche: { ...d.fiche, identification: d.fiche.identification ?? {}, systeme: d.fiche.systeme ?? {}, cloture: d.fiche.cloture ?? {} },
    reponses: d.reponses.map((r) => ({ ...r, commentaire: r.commentaire ?? undefined })),
    etats: d.etats.map((e) => ({ ...e, commentaire: e.commentaire ?? undefined })),
    pieces: d.pieces.filter((p) => !p.supprimee),
    photos: d.photos.map((p) => ({ cible: p.cible })),
    signature: d.photos.some((p) => p.cible === 'signature'),
  };
  return elementsManquants(fc as never, items as never).map((m) => m.message);
}
