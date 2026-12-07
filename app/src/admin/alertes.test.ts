import { describe, expect, it } from 'vitest';
import { calculerAlertes, heureCongo, journee, lireReglages } from './alertes';
import type { ExportDonnees } from './export';

const R = lireReglages([]);
// Lundi 7 décembre 2026, 14 h à Brazzaville (13 h UTC)
const LUNDI_14H = new Date('2026-12-07T13:00:00Z');
const fiche = (id: string, o: Record<string, unknown> = {}) => ({
  id, dab_code: `DAB-${id}`, banque: 'B', agence: 'A', ville: 'Brazzaville', statut: 'terminee', arrivee_at: '2026-12-07T08:00:00Z',
  depart_at: '2026-12-07T10:00:00Z', maj_at: '2026-12-07T10:00:00Z', douteux: false, raisons: [], sans_signature: false,
  identification: { liste_juste: true }, systeme: { licences: { antivirus: 'actif', atmeye: 'actif', vynamic_view: 'actif' }, image_systeme: 'sauvegardee', camera: 'ok' },
  cloture: {}, ...o,
});
const d = (fiches: ReturnType<typeof fiche>[]): ExportDonnees => ({ fiches, reponses: [], etats: [], pieces: [], articles: [] });
const base = { refus: [], derniereActivite: '2026-12-07T12:30:00Z', traitees: new Set<string>(), maintenant: LUNDI_14H, reglages: R };

describe('réglages et heure du Congo', () => {
  it('valeurs par défaut : 3 DAB par jour, 9 h–17 h du lundi au vendredi, 2 h de silence, 4 h de fiche ouverte, 24 h pour valider', () => {
    expect(R).toEqual({ objectif_jour: 3, heure_debut: 9, heure_fin: 17, jours_ouvres: [1, 2, 3, 4, 5], silence_max_minutes: 120, fiche_ouverte_max_minutes: 240, validation_max_heures: 24 });
    expect(lireReglages([{ cle: 'objectif_jour', valeur: '4' }]).objectif_jour).toBe(4);
  });
  it('lit l’heure et le jour à Brazzaville', () => {
    expect(heureCongo(LUNDI_14H)).toEqual({ jour: 1, heure: 14, date: '2026-12-07' });
  });
});

describe('alertes', () => {
  it('aucune alerte quand tout va bien', () => {
    expect(calculerAlertes({ ...base, donnees: d([fiche('1', { statut: 'validee' })]) })).toEqual([]);
  });
  it('rouge : visite douteuse, fiche ouverte trop longtemps, refus d’envoi, tablette silencieuse en journée', () => {
    const a = calculerAlertes({ ...base, derniereActivite: '2026-12-07T09:30:00Z',
      refus: [{ id: 'r1', table_nom: 'photos', cle: 'p1', motif: 'trop gros', at: '2026-12-07T09:00:00Z' }],
      donnees: d([fiche('1', { douteux: true, raisons: ['Visite de moins de 60 min', 'GPS non comparable (site sans coordonnées)'] }),
        fiche('2', { statut: 'brouillon', depart_at: null, arrivee_at: '2026-12-07T08:30:00Z' })]) });
    const rouges = a.filter((x) => x.niveau === 'rouge');
    expect(rouges.map((x) => x.cle)).toEqual(['douteux:1', 'ouverte:2', 'refus:r1', 'silence:2026-12-07']);
    expect(rouges[0].detail).toBe('Visite de moins de 60 min');
    expect(rouges[3].titre).toBe('Aucune activité de la tablette depuis 3 h 30');
  });
  it('pas d’alerte de silence hors des heures de travail ni le week-end', () => {
    const soir = { ...base, derniereActivite: '2026-12-07T09:00:00Z', donnees: d([fiche('1', { statut: 'validee' })]) };
    expect(calculerAlertes({ ...soir, maintenant: new Date('2026-12-07T19:00:00Z') })).toEqual([]);
    expect(calculerAlertes({ ...soir, maintenant: new Date('2026-12-12T13:00:00Z') })).toEqual([]); // samedi
    // le matin, le silence se compte à partir de 9 h, pas depuis la veille au soir
    expect(calculerAlertes({ ...soir, derniereActivite: '2026-12-04T16:00:00Z', maintenant: new Date('2026-12-07T09:30:00Z') })).toEqual([]);
  });
  it('orange : points à vérifier sur une fiche à valider, et fiche qui attend la validation depuis plus de 24 h', () => {
    const a = calculerAlertes({ ...base, donnees: d([
      fiche('1', { sans_signature: true, systeme: { licences: { antivirus: 'actif', atmeye: 'inactive', vynamic_view: 'actif' }, image_systeme: 'sauvegardee', camera: 'ok' } }),
      fiche('2', { depart_at: '2026-12-05T10:00:00Z' }),
    ]) });
    expect(a.map((x) => `${x.niveau}:${x.cle}`)).toEqual(['orange:verifier:1', 'orange:attente:2']);
    expect(a[0].lignes).toEqual(['ATMeye : licence expirée ou inactive', 'Sans signature du gestionnaire']);
  });
  it('bleu : nouveau DAB et fiche renvoyée pas encore reprise', () => {
    const a = calculerAlertes({ ...base, donnees: d([fiche('1', { nouveau: true }), fiche('2', { statut: 'renvoyee' })]) });
    expect(a.filter((x) => x.niveau === 'bleu').map((x) => x.cle)).toEqual(['nouveau:1', 'renvoyee:2']);
  });
  it('une fiche renvoyée que le consultant reprend n’est pas une « fiche ouverte depuis trop longtemps »', () => {
    const a = calculerAlertes({ ...base, donnees: d([fiche('1', { statut: 'brouillon', arrivee_at: '2026-12-03T08:00:00Z', motif_renvoi: 'Photo floue' })]) });
    expect(a.map((x) => x.cle)).toEqual([]);
  });
  it('une alerte marquée « Traité » disparaît, et une fiche validée ne déclenche plus rien', () => {
    const donnees = d([fiche('1', { douteux: true, raisons: ['GPS à 900 m du site'] }), fiche('2', { statut: 'validee', douteux: true, raisons: ['x'] })]);
    expect(calculerAlertes({ ...base, donnees }).map((x) => x.cle)).toEqual(['douteux:1']);
    expect(calculerAlertes({ ...base, donnees, traitees: new Set(['douteux:1']) })).toEqual([]);
  });
});

describe('journée et fin de tournée', () => {
  it('compte les DAB rendus aujourd’hui, la durée moyenne, la fiche en cours et l’activité de la tablette', () => {
    const j = journee({ donnees: d([fiche('1'), fiche('2', { depart_at: '2026-12-04T10:00:00Z', arrivee_at: '2026-12-04T09:00:00Z' }),
      fiche('3', { statut: 'brouillon', depart_at: null, arrivee_at: '2026-12-07T12:20:00Z' })]),
      restants: 10, derniereActivite: '2026-12-07T12:50:00Z', maintenant: LUNDI_14H, reglages: R });
    expect(j).toMatchObject({ faitsAujourdhui: 1, objectif: 3, dureeMoyenneMin: 90, inactifMin: 10,
      enCours: { ficheId: '3', dabCode: 'DAB-3', depuisMin: 40 } });
  });
  it('fin prévue au rythme de 3 par jour, jours ouvrés seulement', () => {
    // lundi 14 h, 1 fait aujourd'hui : encore 2 aujourd'hui, puis 3 par jour → 10 restants = lun (2) + mar, mer (6) + jeu (2)
    const j = journee({ donnees: d([fiche('1')]), restants: 10, derniereActivite: null, maintenant: LUNDI_14H, reglages: R });
    expect(j.finPrevue).toBe('2026-12-10');
    expect(journee({ donnees: d([fiche('1')]), restants: 0, derniereActivite: null, maintenant: LUNDI_14H, reglages: R }).finPrevue).toBeNull();
  });
  it('fin au rythme réel : DAB rendus par jour ouvré depuis la première visite', () => {
    // 2 rendus vendredi 4 et 2 lundi 7 → 2 par jour ; 6 restants, 0 de plus possible lundi (rythme atteint) → mar, mer, jeu
    const f = [fiche('1'), fiche('2'), fiche('3', { arrivee_at: '2026-12-04T08:00:00Z', depart_at: '2026-12-04T10:00:00Z' }),
      fiche('4', { arrivee_at: '2026-12-04T11:00:00Z', depart_at: '2026-12-04T12:00:00Z' })];
    const j = journee({ donnees: d(f), restants: 6, derniereActivite: null, maintenant: LUNDI_14H, reglages: R });
    expect(j.rythmeReel).toBe(2);
    expect(j.finRythmeReel).toBe('2026-12-10');
  });
});
