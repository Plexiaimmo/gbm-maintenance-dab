import { describe, expect, it } from 'vitest';
import { calculerAlertes, fichesIncompletes, heureCongo, journee, lireReglages, niveauParFiche, regrouperAlertes } from './alertes';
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
  it('aujourd’hui : durée moyenne du jour (pas de toute la tournée) et visites douteuses du jour', () => {
    const j = journee({ donnees: d([fiche('1', { douteux: true }), fiche('2', { depart_at: '2026-12-04T13:00:00Z', arrivee_at: '2026-12-04T09:00:00Z' })]),
      restants: 10, derniereActivite: null, maintenant: LUNDI_14H, reglages: R });
    expect(j).toMatchObject({ dureeMoyenneMin: 180, dureeMoyenneJourMin: 120, douteuxAujourdhui: 1 });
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

describe('regroupement par DAB', () => {
  const al = (cle: string, niveau: 'rouge' | 'orange' | 'bleu', ficheId?: string, titre = cle) => ({ cle, niveau, titre, ficheId, dabCode: ficheId ? `DAB-${ficheId}` : undefined });
  it('une seule carte par DAB, au niveau le plus grave, avec toutes ses raisons ; les alertes sans DAB restent seules', () => {
    const g = regrouperAlertes([al('douteux:1', 'rouge', '1', 'Visite douteuse'), al('refus:x', 'rouge', undefined, 'Envoi refusé'),
      al('verifier:1', 'orange', '1', '3 points à vérifier'), al('nouveau:1', 'bleu', '1', 'Nouveau DAB'), al('attente:2', 'orange', '2', 'En attente')]);
    expect(g.map((x) => [x.niveau, x.dabCode ?? '-', x.alertes.map((a) => a.titre)])).toEqual([
      ['rouge', 'DAB-1', ['Visite douteuse', '3 points à vérifier', 'Nouveau DAB']],
      ['rouge', '-', ['Envoi refusé']],
      ['orange', 'DAB-2', ['En attente']],
    ]);
  });
  it('le niveau d’un DAB ne tient compte que de ses propres alertes (pas de celles sans DAB)', () => {
    const n = niveauParFiche([al('refus:x', 'rouge'), al('silence:j', 'rouge'), al('attente:2', 'orange', '2')]);
    expect(n.get('2')).toBe('orange');
    expect(n.get(undefined as never)).toBeUndefined();
    expect(n.size).toBe(1);
  });
});

describe('envoi incomplet dans le suivi', () => {
  const items = [{ id: 'A', libelle: 'Point A', obligatoire: true, photo_requise: false, commentaire_requis: false, modele: 'Tous', actif: true, module: 'PC', ordre: 1 }];
  const modules = ['Lecteur de carte', 'EPP', 'Écran', 'Distributeur', 'Cassettes', 'Imprimantes', 'PC', 'Portes / serrures', 'Onduleur'];
  const ok = (id: string) => fiche(id, { identification: { numero_serie: `SN${id}`, modele: 'ProCash', liste_juste: true },
    systeme: { version_windows: '10', logiciel: 'P', logiciel_version: '1', heure_correcte: true, espace_disque_go: '9', test_interne: 'Tous OK', antiskimming: false,
      licences: { antivirus: 'actif', atmeye: 'actif', vynamic_view: 'actif' }, image_systeme: 'sauvegardee', camera: 'ok' }, cloture: { gestionnaire_nom: 'X' } });
  const donnees = (photosF2: string[]): ExportDonnees => ({
    fiches: [ok('1'), ok('2')], items,
    reponses: ['1', '2'].map((f) => ({ fiche_id: f, item_id: 'A', libelle: 'Point A', valeur: 'OK' })),
    etats: ['1', '2'].flatMap((f) => modules.map((m) => ({ fiche_id: f, module: m, etat: 'Bon' }))), pieces: [], articles: [],
    photos: [...['plaque', 'journal', 'ticket', 'signature'].map((cible) => ({ fiche_id: '1', cible })), ...photosF2.map((cible) => ({ fiche_id: '2', cible }))],
  });
  it('une fiche « à valider » dont la tablette n’a pas tout envoyé est signalée, avec ce qui manque', () => {
    const a = calculerAlertes({ ...base, donnees: donnees(['plaque', 'journal']) });
    expect(a.map((x) => x.cle)).toEqual(['incomplet:2']);
    expect(a[0].titre).toBe('Envoi incomplet : ne pas valider (2 éléments pas encore reçus)');
    expect(a[0].lignes).toEqual(['Photo du ticket test', 'Signature du gestionnaire']);
    expect(fichesIncompletes(donnees(['plaque', 'journal']))).toEqual(new Set(['2']));
  });
  it('sans la liste des photos (ancien chargement), rien n’est signalé', () => {
    const d = donnees([]); delete d.photos;
    expect(calculerAlertes({ ...base, donnees: d })).toEqual([]);
  });
});

describe('refus d’envoi lisibles', () => {
  const d = { ...base, donnees: { fiches: [fiche('7', { dab_code: 'BGFI-BZV-ZANDO' })], reponses: [], etats: [], pieces: [], articles: [] } as ExportDonnees };
  it('le refus est rattaché à la fiche et à son DAB, avec un motif en clair', () => {
    const a = calculerAlertes({ ...d, refus: [
      { id: 'r1', table_nom: 'photos', cle: 'p1', motif: 'Payload too large', at: '2026-12-07T09:00:00Z', fiche_id: '7' },
      { id: 'r2', table_nom: 'reponses', cle: '7|A', motif: 'new row violates row-level security policy', at: '2026-12-07T09:00:00Z' },
    ] }).filter((x) => x.cle.startsWith('refus'));
    expect(a.map((x) => [x.ficheId, x.dabCode, x.titre, x.detail])).toEqual([
      ['7', 'BGFI-BZV-ZANDO', 'Photo refusée par le serveur', 'Fichier trop lourd. La photo reste sur la tablette : demandez au consultant de la reprendre.'],
      ['7', 'BGFI-BZV-ZANDO', 'Réponse refusée par le serveur', 'Accès refusé par le serveur (fiche peut-être déjà validée).'],
    ]);
  });
  it('arrivé après la validation : on le dit simplement', () => {
    const [x] = calculerAlertes({ ...d, refus: [{ id: 'r3', table_nom: 'photos', cle: 'p9', motif: 'Fiche déjà validée', at: '2026-12-07T09:00:00Z', fiche_id: '7' }] }).filter((y) => y.cle.startsWith('refus'));
    expect(x.detail).toBe('Arrivé après la validation de la fiche : rouvrez-la (Renvoyer) si cet élément compte.');
  });
});

describe('bruit des alertes (tournée du 9 décembre)', () => {
  it('les refus d’une fiche inconnue du serveur (DAB supprimé) forment UNE seule alerte, pas une par élément', () => {
    const refus = [
      { id: 'a', table_nom: 'fiches', cle: 'X', motif: 'violates foreign key constraint "fiches_dab_id_fkey"', at: '2026-12-07T09:00:00Z', fiche_id: 'X' },
      { id: 'b', table_nom: 'reponses', cle: 'X|CHK-1', motif: 'new row violates row-level security policy', at: '2026-12-09T09:00:00Z', fiche_id: 'X' },
      { id: 'c', table_nom: 'reponses', cle: 'X|CHK-2', motif: 'new row violates row-level security policy', at: '2026-12-09T09:00:00Z', fiche_id: 'X' },
      { id: 'e', table_nom: 'etats', cle: 'X|PC', motif: 'new row violates row-level security policy', at: '2026-12-09T09:00:00Z', fiche_id: 'X' },
      { id: 'p', table_nom: 'photos', cle: 'p1', motif: 'new row violates row-level security policy', at: '2026-12-09T09:00:00Z', fiche_id: 'X' },
    ];
    const a = calculerAlertes({ ...base, refus, donnees: d([fiche('1', { statut: 'validee' })]) }).filter((x) => x.cle.includes('refus'));
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ cle: 'refus-fiche:X', niveau: 'orange', titre: 'Fiche inconnue du serveur : 5 éléments refusés' });
    expect(a[0].detail).toContain("n'existe plus sur le serveur");
    expect(a[0].lignes).toEqual(['1 fiche', '2 réponses', '1 état de module', '1 photo']);
  });
  it('une vraie fiche refusée pour une autre raison n’est PAS présentée comme une fiche d’essai : alerte rouge avec son motif', () => {
    const refus = [{ id: 'a', table_nom: 'fiches', cle: 'Y', motif: 'new row for relation "fiches" violates check constraint "fiches_statut_check"', at: '2026-12-09T09:00:00Z', fiche_id: 'Y' }];
    const a = calculerAlertes({ ...base, refus, donnees: d([fiche('1', { statut: 'validee' })]) }).filter((x) => x.cle.includes('refus'));
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ cle: 'refus:a', niveau: 'rouge' });
    expect(a[0].detail).toContain('check constraint');
  });
  it('« en attente de validation » se compte depuis la réception par le serveur, pas depuis le départ du site', () => {
    const a = calculerAlertes({ ...base, maintenant: new Date('2026-12-09T13:00:00Z'), derniereActivite: '2026-12-09T12:50:00Z',
      donnees: d([fiche('1', { depart_at: '2026-12-07T10:00:00Z', recu_at: '2026-12-09T09:00:00Z' })]) });
    expect(a.find((x) => x.cle === 'attente:1')).toBeUndefined();
  });
});

describe('raisons d’information', () => {
  it('« GPS absent » ne figure pas dans le détail d’une visite douteuse (information, pas contradiction)', () => {
    const [x] = calculerAlertes({ ...base, donnees: d([fiche('1', { douteux: true, raisons: ['Chevauche la visite du DAB X', 'GPS absent'] })]) })
      .filter((y) => y.cle === 'douteux:1');
    expect(x.detail).toBe('Chevauche la visite du DAB X');
  });
});

describe('demandes de correction du consultant', () => {
  it('une demande ouverte sur une fiche validée devient une alerte orange avec son motif', () => {
    const a = calculerAlertes({ ...base, demandes: [{ id: 'dm1', fiche_id: '9', motif: 'Numéro de série à corriger', at: '2026-12-15T13:00:00Z', traitee_at: null }],
      donnees: d([fiche('9', { statut: 'validee' })]) }).filter((x) => x.cle.startsWith('demande:'));
    expect(a).toHaveLength(1);
    expect(a[0]).toMatchObject({ cle: 'demande:dm1', niveau: 'orange', titre: 'Demande de correction', ficheId: '9' });
    expect(a[0].detail).toContain('Numéro de série à corriger');
  });
  it('une demande déjà traitée (fiche renvoyée) ne fait plus d’alerte', () => {
    const a = calculerAlertes({ ...base, demandes: [{ id: 'dm1', fiche_id: '9', motif: 'x y z w', at: '2026-12-15T13:00:00Z', traitee_at: '2026-12-15T14:00:00Z' }],
      donnees: d([fiche('9', { statut: 'renvoyee' })]) }).filter((x) => x.cle.startsWith('demande:'));
    expect(a).toEqual([]);
  });
});
