import { useEffect, useMemo, useState } from 'react';
import { chargerTableauDeBord, traiterAlerte } from '../../admin/donnees';
import { resumerSuivi, type LigneSuivi } from '../../admin/suivi';
import { calculerAlertes, fichesIncompletes, journee, lireReglages, niveauParFiche, regrouperAlertes, type GroupeAlertes, type Niveau } from '../../admin/alertes';
import { villesConnues } from '../../domaine/codeDab';
import { Icone } from '../../composants/Icone';

const STATUTS: Record<string, string> = { non_visite: 'Non visité', brouillon: 'En cours', terminee: 'À valider', validee: 'Validée', renvoyee: 'Renvoyée' };
const PRIORITE: Record<string, number> = { terminee: 1, brouillon: 2, renvoyee: 3, non_visite: 4, validee: 5 };
const NIVEAUX: { n: Niveau; titre: string }[] = [
  { n: 'rouge', titre: 'À traiter maintenant' }, { n: 'orange', titre: 'À vérifier' }, { n: 'bleu', titre: 'Pour info' },
];
const date = (s: string) => new Date(`${s}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric', month: 'short' });
const depuis = (min: number | null) => (min === null ? 'jamais' : min < 60 ? `il y a ${min} min` : min < 1440 ? `il y a ${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}` : `il y a ${Math.floor(min / 1440)} j`);

type Donnees = Awaited<ReturnType<typeof chargerTableauDeBord>>;

function CarteAlerte({ g, ouvrir, traiter }: { g: GroupeAlertes; ouvrir: (id: string) => void; traiter: (cles: string[]) => void }) {
  return (
    <li className={`alerte-ligne ${g.niveau}`}>
      <div className="alerte-texte">
        <b>{g.dabCode ?? g.alertes[0].titre}</b>
        {g.dabCode
          ? <ul className="raisons">{g.alertes.map((a) => (
            <li key={a.cle} className={a.niveau}>{a.titre}{a.detail ? ` : ${a.detail}` : ''}{a.lignes ? ` : ${a.lignes.join(' · ')}` : ''}</li>
          ))}</ul>
          : g.alertes[0].detail && <span>{g.alertes[0].detail}</span>}
      </div>
      <div className="alerte-actions">
        {g.ficheId && <button className="petit" onClick={() => ouvrir(g.ficheId!)}>Ouvrir la fiche</button>}
        <button className="petit" title="Masquer cette alerte : elle ne reviendra pas" onClick={() => traiter(g.alertes.map((a) => a.cle))}>Vu, masquer</button>
      </div>
    </li>
  );
}

const hm = (m: number) => `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')}`;

export function Suivi({ ouvrir, exporter, synthese }: { ouvrir: (ficheId: string, file?: string[]) => void; exporter?: () => void; synthese?: () => void }) {
  const [d, setD] = useState<Donnees>();
  const [erreur, setErreur] = useState('');
  const [filtres, setFiltres] = useState({ banque: '', ville: '', statut: '', texte: '' });
  const [toutVoir, setToutVoir] = useState(false);
  const [maintenant, setMaintenant] = useState(() => new Date());

  const charger = () => chargerTableauDeBord().then((x) => { setD(x); setMaintenant(new Date()); }).catch((e) => setErreur(e.message));
  useEffect(() => { void charger(); const t = setInterval(() => void charger(), 5 * 60_000); return () => clearInterval(t); }, []);

  const calcul = useMemo(() => {
    if (!d) return undefined;
    const r = resumerSuivi(d.suivi.dabs, d.suivi.fiches, d.suivi.signaux);
    const reglages = lireReglages(d.params);
    const alertes = calculerAlertes({ demandes: d.demandes, donnees: d.donnees as never, refus: d.refus, derniereActivite: d.derniereActivite, traitees: d.traitees, maintenant, reglages });
    const jour = journee({ donnees: d.donnees as never, restants: r.compteurs.restants, derniereActivite: d.derniereActivite, maintenant, reglages });
    return { r, reglages, alertes, jour, groupes: regrouperAlertes(alertes), niveaux: niveauParFiche(alertes), incompletes: fichesIncompletes(d.donnees as never) };
  }, [d, maintenant]);

  if (erreur) return <p className="page erreur">{erreur}</p>;
  if (!calcul) return <p className="page">Chargement…</p>;
  const { r, reglages, alertes, jour, groupes, niveaux, incompletes } = calcul;

  async function traiter(cles: string[]) {
    try { for (const cle of cles) await traiterAlerte(cle); setD((x) => x && { ...x, traitees: new Set([...x.traitees, ...cles]) }); }
    catch (e) { setErreur((e as Error).message); }
  }

  // niveau d'alerte d'un DAB : seulement ses propres alertes (un refus ou un silence ne colore aucune ligne)
  const pire = (ficheId?: string): Niveau | undefined => (ficheId ? niveaux.get(ficheId) : undefined);
  const statutDe = (l: LigneSuivi) => (l.fiche ? l.fiche.statut : 'non_visite');
  const t = filtres.texte.trim().toLowerCase();
  const lignes = r.lignes.filter((l) => (!filtres.banque || l.dab.banque === filtres.banque) && (!filtres.ville || l.dab.ville === filtres.ville)
    && (!filtres.statut || (filtres.statut === 'alerte' ? !!pire(l.fiche?.id) : statutDe(l) === filtres.statut))
    && (!t || [l.dab.code, l.dab.agence, l.dab.banque].some((v) => (v ?? '').toLowerCase().includes(t))))
    .sort((a, b) => (pire(a.fiche?.id) === 'rouge' ? 0 : 1) - (pire(b.fiche?.id) === 'rouge' ? 0 : 1)
      || PRIORITE[statutDe(a)] - PRIORITE[statutDe(b)] || a.dab.code.localeCompare(b.dab.code));
  // file de validation : seulement les fiches arrivées en entier sur le serveur
  // file de validation : d'abord les fiches arrivées en entier, les incomplètes en fin de file (« Passer » permet d'avancer)
  const aValider = r.lignes.filter((l) => l.fiche?.statut === 'terminee').sort((a, b) => a.fiche!.arrivee_at.localeCompare(b.fiche!.arrivee_at)).map((l) => l.fiche!.id);
  const pretes = aValider.filter((id) => !incompletes.has(id));
  const fileAValider = [...pretes, ...aValider.filter((id) => incompletes.has(id))];
  const compte = (s: string) => r.lignes.filter((l) => statutDe(l) === s).length;
  const banques = [...new Set(r.lignes.map((l) => l.dab.banque))].filter(Boolean).sort();
  const villes = villesConnues(r.lignes.map((l) => l.dab.ville)).filter((v) => r.lignes.some((l) => l.dab.ville === v));
  const pastilles = (valeurs: [string, string][], cle: 'banque' | 'ville' | 'statut') => (
    <div className="pastilles filtres-pastilles">{valeurs.map(([v, lib]) => (
      <button key={v} type="button" className={filtres[cle] === v ? 'pastille-choix actif' : 'pastille-choix'} onClick={() => setFiltres({ ...filtres, [cle]: v })}>{lib}</button>
    ))}</div>
  );
  const inactifAlerte = jour.inactifMin !== null && jour.inactifMin > reglages.silence_max_minutes;
  const visibles = toutVoir ? groupes : groupes.slice(0, 6);

  return (
    <div className="page large suivi">
      <div className="entete"><h1>Suivi du relevé Wincor</h1>
        <small className="maj">Actualisé à {maintenant.toLocaleTimeString('fr-FR', { timeZone: 'Africa/Brazzaville', hour: '2-digit', minute: '2-digit' })} (heure de Brazzaville)</small>
        <button className="petit" onClick={charger}>Actualiser</button>
        {fileAValider.length > 0 && <button className={`petit ${pretes.length ? 'principal' : ''}`} onClick={() => ouvrir(fileAValider[0], fileAValider)}>
          {pretes.length ? `Valider les fiches (${pretes.length} prête${pretes.length > 1 ? 's' : ''})` : `Fiches à valider (${fileAValider.length}, envoi incomplet)`}</button>}
        {synthese && <button className="petit" onClick={synthese}>Constats banque et pièces</button>}
        {exporter && <button className="petit" onClick={exporter}>Exporter Excel</button>}</div>

      <section className="aujourdhui" aria-label="Aujourd'hui">
        <div className="tournee-carte"><small>Tournée</small><b>{r.compteurs.visites}<span> / {r.compteurs.total} DAB visités</span></b>
          <div className="progres" role="progressbar" aria-label="DAB visités" aria-valuemin={0} aria-valuemax={r.compteurs.total} aria-valuenow={r.compteurs.visites}>
            <div style={{ width: `${r.compteurs.total ? (100 * r.compteurs.visites) / r.compteurs.total : 0}%` }} /></div>
          <span>{compte('validee')} validés · {compte('terminee')} à valider{compte('brouillon') ? ` · ${compte('brouillon')} en cours` : ''}</span></div>
        <div className={jour.douteuxAujourdhui ? 'nok' : jour.faitsAujourdhui >= jour.objectif ? 'ok' : ''}><small>Aujourd'hui</small><b>{jour.faitsAujourdhui}<span> / {jour.objectif} DAB rendus</span></b>
          <span>{jour.dureeMoyenneJourMin ? `${hm(jour.dureeMoyenneJourMin)} en moyenne sur place` : 'aucune visite terminée'}
            {jour.douteuxAujourdhui > 0 && <strong className="alerte"> · {jour.douteuxAujourdhui} visite{jour.douteuxAujourdhui > 1 ? 's' : ''} douteuse{jour.douteuxAujourdhui > 1 ? 's' : ''}</strong>}</span></div>
        <div className={inactifAlerte ? 'nok' : ''}><small>Tablette</small><b>{jour.inactifMin !== null && jour.inactifMin < 15 ? 'Active' : 'Dernier envoi'}</b><span>{depuis(jour.inactifMin)}</span></div>
        <div><small>En cours</small><b>{jour.enCours ? jour.enCours.dabCode : 'Aucune fiche'}</b>
          <span>{jour.enCours ? `depuis ${hm(jour.enCours.depuisMin)}` : ''}</span></div>
        {/* la date réaliste en grand : celle du rythme constaté ; l'objectif en petit */}
        <div><small>Fin de tournée estimée</small>
          <b>{!r.compteurs.restants ? 'Terminée' : jour.rythmeReel && jour.finRythmeReel ? date(jour.finRythmeReel) : jour.finPrevue ? date(jour.finPrevue) : '—'}</b>
          <span>{!r.compteurs.restants ? '' : jour.rythmeReel
            ? `au rythme constaté (${String(jour.rythmeReel).replace('.', ',')}/jour) · à ${jour.objectif}/jour : ${jour.finPrevue ? date(jour.finPrevue) : '—'}`
            : `à ${jour.objectif} DAB par jour, jours fériés non comptés`}</span></div>
      </section>

      <section className="centre-alertes" aria-label="Alertes">
        <h2>Alertes {groupes.length > 0 && <span className="compte">{groupes.length}</span>}</h2>
        {groupes.length === 0 ? <p className="aucun">Rien à signaler pour l'instant.</p> : <>
          {NIVEAUX.map(({ n, titre }) => {
            const l = visibles.filter((g) => g.niveau === n);
            return l.length ? <div key={n} className={`groupe-alertes ${n}`}><h3>{titre}</h3><ul>{l.map((g) => <CarteAlerte key={g.cle} g={g} ouvrir={(id) => ouvrir(id)} traiter={traiter} />)}</ul></div> : null;
          })}
          {groupes.length > visibles.length && <button className="voir-releves" onClick={() => setToutVoir(true)}><Icone nom="chevronBas" />Voir les {groupes.length - visibles.length} autres alertes</button>}
        </>}
      </section>

      <h2>DAB de la tournée</h2>
      {pastilles([['', `Tous (${r.lignes.length})`], ['alerte', `Avec alerte (${r.lignes.filter((l) => pire(l.fiche?.id)).length})`], ['terminee', `À valider (${compte('terminee')})`],
        ['brouillon', `En cours (${compte('brouillon')})`], ['renvoyee', `Renvoyés (${compte('renvoyee')})`], ['non_visite', `Non visités (${compte('non_visite')})`], ['validee', `Validés (${compte('validee')})`]], 'statut')}
      {villes.length > 1 && pastilles([['', 'Toutes les villes'], ...villes.map((v) => [v, v] as [string, string])], 'ville')}
      {banques.length > 1 && pastilles([['', 'Toutes les banques'], ...banques.map((b) => [b, b] as [string, string])], 'banque')}
      <label className="recherche-zone suivi-recherche"><Icone nom="recherche" />
        <input className="recherche" type="search" placeholder="Code, agence ou banque" value={filtres.texte} onChange={(e) => setFiltres({ ...filtres, texte: e.target.value })} /></label>
      <p className="discret">{lignes.length} DAB</p>

      <table className="tableau tableau-suivi">
        <thead><tr><th>DAB</th><th>Banque · agence</th><th>Ville</th><th>Statut</th><th>Visite</th><th>Alerte</th></tr></thead>
        <tbody>{lignes.map((l) => {
          const n = pire(l.fiche?.id);
          return (
            <tr key={l.dab.id} className={`${l.fiche ? 'cliquable' : ''} ${n === 'rouge' ? 'nok' : ''}`} onClick={() => l.fiche && ouvrir(l.fiche.id, l.fiche.statut === 'terminee' ? fileAValider : undefined)}>
              <td className="c-dab"><b>{l.dab.code}</b>{l.dab.nouveau && <> <span className="statut brouillon">Nouveau</span></>}</td>
              <td className="c-lieu">{l.dab.banque} · {l.dab.agence}</td><td className="c-lieu">{l.dab.ville}</td>
              <td><span className={`statut ${statutDe(l)}`}>{STATUTS[statutDe(l)]}</span>{l.nbFiches > 1 ? ` ${l.nbFiches} visites` : ''}</td>
              <td>{l.fiche ? new Date(l.fiche.arrivee_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Africa/Brazzaville' }) : ''}</td>
              <td>{n && <span className={`pastille-alerte ${n}`}>{alertes.filter((a) => a.ficheId && a.ficheId === l.fiche?.id).length}</span>}</td>
            </tr>
          );
        })}</tbody>
      </table>
    </div>
  );
}
