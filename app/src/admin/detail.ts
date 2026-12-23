import { estAbandonnee } from '../domaine/completude';

/** Mise en forme du détail d'une fiche pour l'administrateur : montrer d'abord ce qui demande une décision. */

interface Item { id: string; libelle: string }
interface Reponse { item_id: string; valeur: string; commentaire?: string | null }

/**
 * Points du préventif à afficher. Par défaut, seulement ce qui mérite un regard :
 * un point non OK, un point commenté ou un point photographié. Les OK sans remarque sont comptés.
 */
export function preventifAffiche<I extends Item, R extends Reponse>(items: I[], reponses: R[], toutVoir: boolean, photos: Set<string> = new Set()) {
  const repondus = items.flatMap((item) => {
    const r = reponses.find((x) => x.item_id === item.id);
    return r ? [{ item, r }] : [];
  });
  const notable = ({ item, r }: { item: I; r: R }) => r.valeur !== 'OK' || !!r.commentaire?.trim() || photos.has(`item:${item.id}`);
  const lignes = toutVoir ? repondus : repondus.filter(notable);
  return { lignes, masques: repondus.length - lignes.length, total: repondus.length };
}

/** Une ligne lisible pour la partie système (sans « Windows Windows 10 »). */
export function ligneSysteme(s: Record<string, unknown>): string {
  if (s.acces_impossible) return `Système non relevé : ${String(s.motif_acces ?? '').trim() || 'motif non précisé'}`;
  const v = String(s.version_windows ?? '').trim();
  const parties = [
    v && (/windows/i.test(v) ? v : `Windows ${v}`),
    [s.logiciel, s.logiciel_version].filter((x) => String(x ?? '').trim()).join(' '),
    s.heure_correcte === undefined ? '' : `heure ${s.heure_correcte ? 'correcte' : 'INCORRECTE'}`,
    String(s.espace_disque_go ?? '').trim() && `${s.espace_disque_go} Go libres`,
    s.antiskimming === undefined ? '' : `anti-skimming : ${s.antiskimming ? 'oui' : 'non'}`,
  ];
  return parties.filter(Boolean).join(' · ');
}

const sn = (v: unknown) => String(v ?? '').replace(/\s/g, '').toUpperCase();

/** Code de l'autre DAB qui porte le même n° de série (base ou relevé rendu), s'il y en a un. */
export function doublonSerie(numero: unknown, dabId: string, dabs: { id: string; code: string; numero_serie: string | null }[],
  fiches: { dab_id: string; statut: string; identification?: Record<string, unknown> | null }[]): string | undefined {
  const n = sn(numero);
  if (!n) return undefined;
  const base = dabs.find((x) => x.id !== dabId && sn(x.numero_serie) === n);
  if (base) return base.code;
  const f = fiches.find((x) => x.dab_id !== dabId && ['terminee', 'validee'].includes(x.statut)
    && !estAbandonnee({ identification: x.identification ?? {} } as never) && sn(x.identification?.numero_serie) === n);
  return f ? dabs.find((x) => x.id === f.dab_id)?.code ?? 'un autre DAB' : undefined;
}

const pareil = (a: unknown, b: unknown) => String(a ?? '').trim().toLowerCase().replace(/\s+/g, ' ') === String(b ?? '').trim().toLowerCase().replace(/\s+/g, ' ');

/** Ce que « Valider et mettre à jour le DAB » écrira réellement dans la base (mêmes règles que la fonction serveur). */
export function changementsBase(f: Record<string, any>, dab: Record<string, any>): string[] {
  const id = f.identification ?? {};
  const l: string[] = [];
  const releveSn = sn(id.numero_serie);
  if (releveSn && releveSn !== sn(dab.numero_serie)) l.push(`N° de série : ${dab.numero_serie || '(vide)'} → ${releveSn}`);
  const champs: [string, string, unknown][] = [
    ['modele', 'Modèle', dab.modele], ['marque', 'Marque', dab.marque], ['ville', 'Ville', dab.ville],
    ['code_affiche', 'Code affiché', dab.code_banque], ['banque', 'Banque', dab.sites?.banques?.code], ['agence', 'Agence', dab.sites?.nom],
  ];
  for (const [k, nom, avant] of champs) {
    const v = String(id[k] ?? '').trim();
    if (v && !pareil(v, avant)) l.push(`${nom} : ${String(avant ?? '').trim() || '(vide)'} → ${v}`);
  }
  if (f.arrivee_lat != null && (f.arrivee_precision ?? 9999) <= 50 && dab.sites && dab.sites.lat == null) l.push('Position GPS du site (absente de la base)');
  return l;
}

/** La position d'arrivée telle que l'administrateur la lit : précision, et délai si elle a été captée pendant la visite. */
export function lignePosition(f: Record<string, any>): string {
  if (f.arrivee_lat == null)
    return f.gps_motif === 'refuse' ? 'Non captée (GPS refusé sur la tablette)' : 'Non captée pendant la visite (GPS indisponible)';
  const retard = f.arrivee_gps_at ? Math.floor((Date.parse(f.arrivee_gps_at) - Date.parse(f.arrivee_at)) / 60000) : 0;
  return `${Number(f.arrivee_lat).toFixed(5)}, ${Number(f.arrivee_lng).toFixed(5)} (±${Math.round(f.arrivee_precision ?? 0)} m)`
    + (retard >= 2 ? `, captée ${retard} min après l’arrivée` : '');
}
