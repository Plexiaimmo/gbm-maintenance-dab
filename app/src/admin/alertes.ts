import type { ExportDonnees } from './export';
import { synthese } from './synthese';
import { estAbandonnee } from '../domaine/completude';
import { envoiIncomplet } from './verdict';
import { estInfo } from './suivi';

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
export interface Refus { id: string; table_nom: string; cle: string; motif: string; at: string; fiche_id?: string | null }
export interface Demande { id: string; fiche_id: string; motif: string; at: string; traitee_at: string | null }
export interface EntreeAlertes {
  demandes?: Demande[]; donnees: ExportDonnees; refus: Refus[]; derniereActivite: string | null; traitees: Set<string>; maintenant: Date; reglages: Reglages;
}

/** Ce qui manque sur la copie serveur d'une fiche (vide si la liste des photos n'a pas été chargée). */
function manquesServeur(d: ExportDonnees, ficheId: string): string[] {
  if (!d.photos || !d.items) return [];
  const f = d.fiches.find((x) => x.id === ficheId)!;
  return envoiIncomplet({ fiche: f, reponses: d.reponses.filter((r) => r.fiche_id === ficheId), etats: d.etats.filter((e) => e.fiche_id === ficheId),
    pieces: d.pieces.filter((p) => p.fiche_id === ficheId), photos: d.photos.filter((p) => p.fiche_id === ficheId), items: d.items });
}

/** Fiches « à valider » dont tout n'est pas encore arrivé : hors de la file de validation. */
export function fichesIncompletes(d: ExportDonnees): Set<string> {
  return new Set(d.fiches.filter((f) => f.statut === 'terminee' && manquesServeur(d, f.id).length).map((f) => f.id));
}

const NOMS_TABLES: Record<string, string> = { dab: 'Nouveau DAB', fiches: 'Fiche', reponses: 'Réponse', etats: 'État de module', pieces: 'Pièce', photos: 'Photo' };

/** Le message technique du serveur, traduit en ce que l'administrateur doit en faire. */
export function motifLisible(table: string, motif: string): string {
  if (/déjà validée/i.test(motif)) return 'Arrivé après la validation de la fiche : rouvrez-la (Renvoyer) si cet élément compte.';
  if (/too large|trop (gros|lourd)|413/i.test(motif))
    return `Fichier trop lourd.${table === 'photos' ? ' La photo reste sur la tablette : demandez au consultant de la reprendre.' : ''}`;
  if (/row-level security|permission denied|42501/i.test(motif)) return 'Accès refusé par le serveur (fiche peut-être déjà validée).';
  if (/duplicate key|23505/i.test(motif)) return 'Existe déjà sur le serveur (doublon).';
  if (/foreign key|23503/i.test(motif)) return 'Le DAB ou la fiche liée est introuvable sur le serveur.';
  if (/check constraint|23514|invalid input|22P02/i.test(motif)) return `Valeur refusée par le serveur (${motif}).`;
  return motif;
}
const LIBELLES_REFUS = { fiches: ['fiche', 'fiches'], reponses: ['réponse', 'réponses'], etats: ['état de module', 'états de module'],
  pieces: ['pièce', 'pièces'], photos: ['photo', 'photos'] } as const;
const ORDRE: Record<Niveau, number> = { rouge: 0, orange: 1, bleu: 2 };

/** Ce qui demande l'attention de l'administrateur, du plus urgent au moins urgent. Une fiche validée ne déclenche plus rien. */
export function calculerAlertes(e: EntreeAlertes): Alerte[] {
  const { donnees: d, maintenant, reglages: r } = e;
  const now = maintenant.getTime();
  const a: Alerte[] = [];
  const s = synthese(d);
  const fiches = d.fiches.filter((f) => f.statut !== 'validee' && !estAbandonnee(f as never));
  const ref = (f: (typeof fiches)[number]) => ({ ficheId: f.id, dabCode: f.dab_code });

  // le consultant demande de rouvrir une fiche validée : l'administrateur la renvoie (ce qui clôt la demande)
  for (const dm of e.demandes ?? []) {
    const f = d.fiches.find((x) => x.id === dm.fiche_id);
    if (!f || dm.traitee_at || f.statut !== 'validee') continue;
    a.push({ cle: `demande:${dm.id}`, niveau: 'orange', titre: 'Demande de correction', ficheId: f.id, dabCode: f.dab_code,
      detail: `Le consultant demande de rouvrir cette fiche validée : ${dm.motif}` });
  }

  for (const f of fiches) {
    if (f.douteux) a.push({ cle: `douteux:${f.id}`, niveau: 'rouge', titre: 'Visite douteuse', ...ref(f),
      detail: f.raisons.filter((x) => !estInfo(x)).join(' · ') });
    if (s.ecarts.some((x) => x.dab.ficheId === f.id && x.doublon)) a.push({ cle: `doublon:${f.id}`, niveau: 'rouge', titre: 'Numéro de série en double', ...ref(f),
      detail: s.ecarts.find((x) => x.dab.ficheId === f.id)!.lignes.find((l) => l.startsWith('Même n° de série')) });
    // une fiche renvoyée puis reprise par le consultant n'est pas « ouverte depuis l'arrivée » : on ne la compte pas
    if (f.statut === 'brouillon' && !f.motif_renvoi && minutes(Date.parse(f.arrivee_at), now) > r.fiche_ouverte_max_minutes)
      a.push({ cle: `ouverte:${f.id}`, niveau: 'rouge', titre: `Fiche ouverte depuis ${duree(minutes(Date.parse(f.arrivee_at), now))}`, ...ref(f) });
  }
  // Refus d'une fiche que le serveur ne connaît pas (son DAB a été supprimé, en général une fiche d'essai restée sur la tablette) :
  // une seule alerte par fiche, sinon chaque réponse, état et photo refusés ferait sa propre carte rouge.
  const inconnues = new Map<string, Refus[]>();
  const refusFiche = (id: string) => e.refus.some((x) => (x.fiche_id ?? x.cle.split('|')[0]) === id && /foreign key|23503|fiches_dab_id_fkey/i.test(x.motif ?? ''));
  for (const x of e.refus) {
    // la fiche concernée : déclarée par la tablette, sinon lue dans la clé (fiche, réponse, état de module)
    const ficheId = x.fiche_id ?? (['fiches', 'reponses', 'etats'].includes(x.table_nom) ? x.cle.split('|')[0] : undefined);
    const f = ficheId ? d.fiches.find((y) => y.id === ficheId) : undefined;
    if (ficheId && !f) {
      // regroupés (et présentés comme une fiche d'essai) seulement si la cause est un DAB absent du serveur
      const cause = refusFiche(ficheId);
      if (cause) { inconnues.set(ficheId, [...(inconnues.get(ficheId) ?? []), x]); continue; }
    }
    a.push({ cle: `refus:${x.id}`, niveau: 'rouge', titre: `${NOMS_TABLES[x.table_nom] ?? x.table_nom} ${x.table_nom === 'etats' || x.table_nom === 'dab' ? 'refusé' : 'refusée'} par le serveur`, at: x.at,
      ...(f ? ref(f) : {}), detail: motifLisible(x.table_nom, x.motif) });
  }
  for (const [ficheId, l] of inconnues) {
    const lignes = (Object.keys(LIBELLES_REFUS) as (keyof typeof LIBELLES_REFUS)[]).flatMap((t) => {
      const n = l.filter((x) => x.table_nom === t).length;
      return n ? [`${n} ${LIBELLES_REFUS[t][n > 1 ? 1 : 0]}`] : [];
    });
    a.push({ cle: `refus-fiche:${ficheId}`, niveau: 'orange', titre: `Fiche inconnue du serveur : ${l.length} élément${l.length > 1 ? 's' : ''} refusé${l.length > 1 ? 's' : ''}`,
      at: l.map((x) => x.at).sort()[0], lignes,
      detail: "Son DAB n'existe plus sur le serveur : c'est en général une fiche d'essai restée sur la tablette. Rien à faire si c'était un essai ; sinon, rétablissez le DAB et la fiche repartira." });
  }

  // Tablette silencieuse pendant les heures de travail (le matin, on compte à partir de l'heure de début)
  const c = heureCongo(maintenant);
  if (d.fiches.length && r.jours_ouvres.includes(c.jour) && c.heure >= r.heure_debut && c.heure < r.heure_fin) {
    const depuis = Math.max(e.derniereActivite ? Date.parse(e.derniereActivite) : 0, aHeureCongo(c.date, r.heure_debut));
    const m = minutes(depuis, now);
    if (m > r.silence_max_minutes) a.push({ cle: `silence:${c.date}`, niveau: 'rouge', titre: `Aucune activité de la tablette depuis ${duree(m)}` });
  }

  for (const f of fiches.filter((x) => x.statut === 'terminee')) {
    const manque = manquesServeur(d, f.id);
    if (manque.length) a.push({ cle: `incomplet:${f.id}`, niveau: 'orange', ...ref(f), lignes: manque,
      titre: `Envoi incomplet : ne pas valider (${manque.length} élément${manque.length > 1 ? 's' : ''} pas encore reçu${manque.length > 1 ? 's' : ''})` });
    const lignes = [
      ...(s.ecarts.find((x) => x.dab.ficheId === f.id)?.lignes ?? []).filter((l) => !l.startsWith('Même n° de série') && l !== 'Nouveau DAB ajouté sur le terrain'),
      ...(s.securite.find((x) => x.dab.ficheId === f.id)?.alertes ?? []),
      ...(f.sans_signature ? ['Sans signature du gestionnaire'] : []),
    ];
    if (lignes.length) a.push({ cle: `verifier:${f.id}`, niveau: 'orange', titre: `${lignes.length} point${lignes.length > 1 ? 's' : ''} à vérifier avant de valider`, lignes, ...ref(f) });
    // l'attente commence quand l'administrateur peut valider : fiche terminée ET reçue par le serveur (envoi parfois différé de plusieurs jours)
    const recu = (f as { recu_at?: string | null }).recu_at;
    const rendue = Math.max(Date.parse(String(f.depart_at ?? f.maj_at ?? f.arrivee_at)), recu ? Date.parse(recu) : 0);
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
  const duJour = rendues.filter((f) => heureCongo(new Date(f.depart_at!)).date === aujourdhui);
  const faitsAujourdhui = duJour.length;
  const dureesDe = (l: typeof rendues) => l.map((f) => minutes(Date.parse(f.arrivee_at), Date.parse(f.depart_at!))).filter((m) => m > 0);
  const moyenne = (l: number[]) => (l.length ? Math.round(l.reduce((x, y) => x + y, 0) / l.length) : null);
  const durees = dureesDe(rendues);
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
    dureeMoyenneMin: moyenne(durees), dureeMoyenneJourMin: moyenne(dureesDe(duJour)),
    douteuxAujourdhui: duJour.filter((f) => f.douteux).length,
    enCours: enCoursF ? { ficheId: enCoursF.id, dabCode: enCoursF.dab_code, depuisMin: minutes(Date.parse(enCoursF.arrivee_at), now) } : null,
    inactifMin: e.derniereActivite ? minutes(Date.parse(e.derniereActivite), now) : null,
    restants: e.restants,
    finPrevue: projeter(e.restants, r.objectif_jour, faitsAujourdhui, maintenant, r),
    rythmeReel, finRythmeReel: projeter(e.restants, rythmeReel, faitsAujourdhui, maintenant, r),
  };
}

export interface GroupeAlertes { cle: string; niveau: Niveau; ficheId?: string; dabCode?: string; alertes: Alerte[] }

/** Une carte par DAB (toutes ses raisons, au niveau le plus grave) ; une alerte sans DAB (refus, silence) reste seule. */
export function regrouperAlertes(alertes: Alerte[]): GroupeAlertes[] {
  const groupes: GroupeAlertes[] = [];
  for (const a of alertes) {
    const g = a.ficheId ? groupes.find((x) => x.ficheId === a.ficheId) : undefined;
    if (g) { g.alertes.push(a); if (ORDRE[a.niveau] < ORDRE[g.niveau]) g.niveau = a.niveau; }
    else groupes.push({ cle: a.ficheId ? `fiche:${a.ficheId}` : a.cle, niveau: a.niveau, ficheId: a.ficheId, dabCode: a.dabCode, alertes: [a] });
  }
  return groupes.sort((x, y) => ORDRE[x.niveau] - ORDRE[y.niveau]);
}

/** Niveau d'alerte le plus grave de chaque fiche (les alertes sans fiche ne colorent aucun DAB). */
export function niveauParFiche(alertes: Alerte[]): Map<string, Niveau> {
  const m = new Map<string, Niveau>();
  for (const a of alertes) {
    if (!a.ficheId) continue;
    const n = m.get(a.ficheId);
    if (!n || ORDRE[a.niveau] < ORDRE[n]) m.set(a.ficheId, a.niveau);
  }
  return m;
}
