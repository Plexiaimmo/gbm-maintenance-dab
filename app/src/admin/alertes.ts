import type { ExportDonnees } from './export';
import { synthese } from './synthese';
import { estAbandonnee } from '../domaine/completude';

export interface Reglages {
  objectif_jour: number; heure_debut: number; heure_fin: number; jours_ouvres: number[];
  silence_max_minutes: number; fiche_ouverte_max_minutes: number; validation_max_heures: number;
}
const DEFAUT: Reglages = { objectif_jour: 3, heure_debut: 9, heure_fin: 17, jours_ouvres: [1, 2, 3, 4, 5],
  silence_max_minutes: 120, fiche_ouverte_max_minutes: 240, validation_max_heures: 24 };

/** Réglages lus dans la table « parametres » ; une valeur absente ou illisible garde sa valeur par défaut. */
export function lireReglages(params: { cle: string; valeur: string }[]): Reglages {
  const r: Reglages = { ...DEFAUT, jours_ouvres: [...DEFAUT.jours_ouvres] };
  for (const { cle, valeur } of params) {
    if (cle === 'jours_ouvres') { const j = valeur.split(',').map(Number).filter((n) => n >= 1 && n <= 7); if (j.length) r.jours_ouvres = j; }
    else if (cle in r) { const n = Number(valeur); if (Number.isFinite(n)) (r as unknown as Record<string, number>)[cle] = n; }
  }
  return r;
}

const FUSEAU = 'Africa/Brazzaville'; // UTC+1 toute l'année
/** Jour (1 = lundi … 7 = dimanche), heure et date à Brazzaville. */
export function heureCongo(d: Date): { jour: number; heure: number; date: string } {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: FUSEAU, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', hourCycle: 'h23', weekday: 'short' }).formatToParts(d).map((x) => [x.type, x.value]));
  const jours: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
  return { jour: jours[p.weekday], heure: Number(p.hour), date: `${p.year}-${p.month}-${p.day}` };
}
const aHeureCongo = (date: string, heure: number) => Date.parse(`${date}T${String(heure).padStart(2, '0')}:00:00+01:00`);
const minutes = (a: number, b: number) => Math.floor((b - a) / 60000);
const duree = (min: number) => { const h = Math.floor(min / 60), m = min % 60; return h ? `${h} h${m ? ` ${String(m).padStart(2, '0')}` : ''}` : `${m} min`; };

export type Niveau = 'rouge' | 'orange' | 'bleu';
export interface Alerte { cle: string; niveau: Niveau; titre: string; detail?: string; lignes?: string[]; ficheId?: string; dabCode?: string; at?: string }
export interface Refus { id: string; table_nom: string; cle: string; motif: string; at: string }
export interface EntreeAlertes {
  donnees: ExportDonnees; refus: Refus[]; derniereActivite: string | null; traitees: Set<string>; maintenant: Date; reglages: Reglages;
}

const NOMS_TABLES: Record<string, string> = { dab: 'DAB', fiches: 'Fiche', reponses: 'Réponse', etats: 'État de module', pieces: 'Pièce', photos: 'Photo' };
const ORDRE: Record<Niveau, number> = { rouge: 0, orange: 1, bleu: 2 };

/** Ce qui demande l'attention de l'administrateur, du plus urgent au moins urgent. Une fiche validée ne déclenche plus rien. */
export function calculerAlertes(e: EntreeAlertes): Alerte[] {
  const { donnees: d, maintenant, reglages: r } = e;
  const now = maintenant.getTime();
  const a: Alerte[] = [];
  const s = synthese(d);
  const fiches = d.fiches.filter((f) => f.statut !== 'validee' && !estAbandonnee(f as never));
  const ref = (f: (typeof fiches)[number]) => ({ ficheId: f.id, dabCode: f.dab_code });

  for (const f of fiches) {
    if (f.douteux) a.push({ cle: `douteux:${f.id}`, niveau: 'rouge', titre: 'Visite douteuse', ...ref(f),
      detail: f.raisons.filter((x) => !x.startsWith('GPS non comparable')).join(' · ') });
    if (s.ecarts.some((x) => x.dab.ficheId === f.id && x.doublon)) a.push({ cle: `doublon:${f.id}`, niveau: 'rouge', titre: 'Numéro de série en double', ...ref(f),
      detail: s.ecarts.find((x) => x.dab.ficheId === f.id)!.lignes.find((l) => l.startsWith('Même n° de série')) });
    // une fiche renvoyée puis reprise par le consultant n'est pas « ouverte depuis l'arrivée » : on ne la compte pas
    if (f.statut === 'brouillon' && !f.motif_renvoi && minutes(Date.parse(f.arrivee_at), now) > r.fiche_ouverte_max_minutes)
      a.push({ cle: `ouverte:${f.id}`, niveau: 'rouge', titre: `Fiche ouverte depuis ${duree(minutes(Date.parse(f.arrivee_at), now))}`, ...ref(f) });
  }
  for (const x of e.refus) a.push({ cle: `refus:${x.id}`, niveau: 'rouge', titre: 'Envoi refusé par le serveur', at: x.at,
    detail: `${NOMS_TABLES[x.table_nom] ?? x.table_nom} ${x.cle} : ${x.motif}` });

  // Tablette silencieuse pendant les heures de travail (le matin, on compte à partir de l'heure de début)
  const c = heureCongo(maintenant);
  if (d.fiches.length && r.jours_ouvres.includes(c.jour) && c.heure >= r.heure_debut && c.heure < r.heure_fin) {
    const depuis = Math.max(e.derniereActivite ? Date.parse(e.derniereActivite) : 0, aHeureCongo(c.date, r.heure_debut));
    const m = minutes(depuis, now);
    if (m > r.silence_max_minutes) a.push({ cle: `silence:${c.date}`, niveau: 'rouge', titre: `Aucune activité de la tablette depuis ${duree(m)}` });
  }

  for (const f of fiches.filter((x) => x.statut === 'terminee')) {
    const lignes = [
      ...(s.ecarts.find((x) => x.dab.ficheId === f.id)?.lignes ?? []).filter((l) => !l.startsWith('Même n° de série') && l !== 'Nouveau DAB ajouté sur le terrain'),
      ...(s.securite.find((x) => x.dab.ficheId === f.id)?.alertes ?? []),
      ...(f.sans_signature ? ['Sans signature du gestionnaire'] : []),
    ];
    if (lignes.length) a.push({ cle: `verifier:${f.id}`, niveau: 'orange', titre: `${lignes.length} point${lignes.length > 1 ? 's' : ''} à vérifier avant de valider`, lignes, ...ref(f) });
    const rendue = Date.parse(String(f.depart_at ?? f.maj_at ?? f.arrivee_at));
    if (minutes(rendue, now) > r.validation_max_heures * 60)
      a.push({ cle: `attente:${f.id}`, niveau: 'orange', titre: `En attente de validation depuis ${duree(minutes(rendue, now))}`, ...ref(f) });
  }
  for (const f of fiches) {
    if (f.nouveau) a.push({ cle: `nouveau:${f.id}`, niveau: 'bleu', titre: 'Nouveau DAB ajouté sur le terrain', ...ref(f) });
    if (f.statut === 'renvoyee') a.push({ cle: `renvoyee:${f.id}`, niveau: 'bleu', titre: 'Renvoyée au consultant, pas encore reprise', ...ref(f) });
  }
  return a.filter((x) => !e.traitees.has(x.cle)).sort((x, y) => ORDRE[x.niveau] - ORDRE[y.niveau]);
}

const RENDUES = ['terminee', 'validee'];
const joursSuivants = (date: string, n: number) => { const t = new Date(`${date}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
const jourSemaine = (date: string) => { const j = new Date(`${date}T12:00:00Z`).getUTCDay(); return j === 0 ? 7 : j; };

/** Date du dernier jour de travail nécessaire pour finir, à « parJour » DAB par jour ouvré ; null si rien à faire. */
function projeter(restants: number, parJour: number, faitsAujourdhui: number, maintenant: Date, r: Reglages): string | null {
  if (restants <= 0 || parJour <= 0) return null;
  const c = heureCongo(maintenant);
  let reste = restants - (r.jours_ouvres.includes(c.jour) && c.heure < r.heure_fin ? Math.max(0, parJour - faitsAujourdhui) : 0);
  if (reste <= 0) return c.date;
  for (let i = 1; i < 1000; i++) {
    const j = joursSuivants(c.date, i);
    if (!r.jours_ouvres.includes(jourSemaine(j))) continue;
    reste -= parJour;
    if (reste <= 1e-9) return j;
  }
  return null;
}

/** Le bandeau « Aujourd'hui » : rythme du jour, fiche en cours, activité de la tablette, fin de tournée estimée. */
export function journee(e: { donnees: ExportDonnees; restants: number; derniereActivite: string | null; maintenant: Date; reglages: Reglages }) {
  const { maintenant, reglages: r } = e;
  const now = maintenant.getTime();
  const aujourdhui = heureCongo(maintenant).date;
  const fiches = e.donnees.fiches.filter((f) => !estAbandonnee(f as never));
  const rendues = fiches.filter((f) => RENDUES.includes(f.statut) && f.depart_at);
  const faitsAujourdhui = rendues.filter((f) => heureCongo(new Date(f.depart_at!)).date === aujourdhui).length;
  const durees = rendues.map((f) => minutes(Date.parse(f.arrivee_at), Date.parse(f.depart_at!))).filter((m) => m > 0);
  const enCoursF = fiches.filter((f) => f.statut === 'brouillon').sort((a, b) => b.arrivee_at.localeCompare(a.arrivee_at))[0];
  const joursTravailles = (() => {
    if (!rendues.length) return 0;
    const premier = rendues.map((f) => heureCongo(new Date(f.depart_at!)).date).sort()[0];
    let n = 0;
    for (let j = premier; j <= aujourdhui; j = joursSuivants(j, 1)) if (r.jours_ouvres.includes(jourSemaine(j))) n++;
    return n;
  })();
  const rythmeReel = joursTravailles ? Math.round((rendues.length / joursTravailles) * 10) / 10 : 0;
  return {
    faitsAujourdhui, objectif: r.objectif_jour,
    dureeMoyenneMin: durees.length ? Math.round(durees.reduce((x, y) => x + y, 0) / durees.length) : null,
    enCours: enCoursF ? { ficheId: enCoursF.id, dabCode: enCoursF.dab_code, depuisMin: minutes(Date.parse(enCoursF.arrivee_at), now) } : null,
    inactifMin: e.derniereActivite ? minutes(Date.parse(e.derniereActivite), now) : null,
    restants: e.restants,
    finPrevue: projeter(e.restants, r.objectif_jour, faitsAujourdhui, maintenant, r),
    rythmeReel, finRythmeReel: projeter(e.restants, rythmeReel, faitsAujourdhui, maintenant, r),
  };
}
