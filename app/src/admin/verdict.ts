import { derogations, elementsManquants } from '../domaine/completude';
import { alertesSecurite } from '../domaine/securite';
import { CORRECTIONS } from './export';

type Obj = Record<string, any>;
/** Ce que l'administrateur doit regarder avant de valider une fiche ; « conforme » s'il n'y a rien. */
export function verdictFiche(e: { fiche: Obj; dab: Obj; signal?: { douteux: boolean; raisons: string[] } | null; reponses: Obj[]; items: Obj[] }) {
  const id = e.fiche.identification ?? {};
  const sn = (v: unknown) => String(v ?? '').replace(/\s/g, '').toUpperCase();
  const points = [
    ...(e.signal?.douteux ? e.signal.raisons.filter((r) => !r.startsWith('GPS non comparable')) : []),
    ...derogations({ fiche: e.fiche, reponses: e.reponses } as never, e.items as never),
    ...alertesSecurite(e.fiche.systeme ?? {}),
    ...(sn(id.numero_serie) && sn(id.numero_serie) !== sn(e.dab.numero_serie) ? [`N° de série : ${e.dab.numero_serie || '(vide)'} → ${sn(id.numero_serie)}`] : []),
    ...(String(id.modele ?? '').trim() && String(id.modele).trim().toLowerCase() !== String(e.dab.modele ?? '').trim().toLowerCase() ? [`Modèle : ${e.dab.modele || '(vide)'} → ${String(id.modele).trim()}`] : []),
    ...CORRECTIONS.filter(([k]) => String(id[k] ?? '').trim()).map(([k, l]) => `${l} : ${String(id[k]).trim()}`),
    ...(e.fiche.sans_signature ? ['Sans signature du gestionnaire'] : []),
  ];
  return { conforme: points.length === 0, points };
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
