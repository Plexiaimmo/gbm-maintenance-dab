import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { supabase } from '../supabase';
import { db } from '../local/db';
import { chargerReferentiel } from '../local/referentiel';
import { deconnecter } from '../local/session';
import { LogoBanque, LogoGbm } from '../composants/Logos';
import { Icone } from '../composants/Icone';
import { Champ, OuiNon } from '../ecrans/parties/Commun';
import { ChampScan } from '../composants/Scanner';
import { VILLES_PRINCIPALES } from '../domaine/codeDab';
import type { Dab } from '../domaine/types';
import { base } from './base';
import { ajouterDab, arriver, commencer, creerAppel, deposer, demanderPiece, nouvelleIntervention, prendreAppel, reprendreAppel, suivrePosition } from './gestes';
import { enAttenteEnvoi, refusEnvoi, synchroniserTechnicien, type Bilan } from './synchro';
import { jourSeul, OUVERTS, preventifARouvrir, PRIORITES, STATUTS_INTER, trierAppels } from './regles';
import type { Appel, Priorite } from './types';
import { Chrono, ChoixArticle, EtiquetteAppel, Pastilles, Vide, useListe } from './composants';
import { ChoixDab, FicheIntervention } from './FicheIntervention';
import './technicien.css';

const MagasinTablette = lazy(() => import('../../bureau/src/exploitation/MagasinTablette'));

type Onglet = 'appels' | 'preventif' | 'pieces' | 'dab' | 'magasin';
type Ecran = { n: Onglet } | { n: 'nouvel-appel'; dab?: string } | { n: 'appel'; id: string } | { n: 'fiche'; id: string } | { n: 'fiche-dab'; id: string } | { n: 'nouveau-dab' } | { n: 'notifs' };
const ONGLETS: [Onglet, string][] = [['appels', 'Appels'], ['preventif', 'Préventif'], ['pieces', 'Mes pièces'], ['dab', 'DAB']];
const MAGASIN: [Onglet, string] = ['magasin', 'Magasin'];
const CLE = 'technicien:ecran';
const lire = (): Ecran => { try { const e = JSON.parse(localStorage.getItem(CLE) ?? 'null') as Ecran | null; if (e?.n) return e; } catch { /* repart de l'accueil */ } return { n: 'appels' }; };

/** Liste des DAB et des pièces ; un DAB ajouté ici et pas encore reçu par le bureau y reste. Hors ligne : la liste de la tablette ne bouge pas. */
async function actualiserReferentiel() {
  try {
    const enAttente = (await base.gestes.where('objet').notEqual('').filter((g) => g.fonction === 'creer_dab').toArray()).map((g) => g.objet);
    const gardes = (await db.dab.bulkGet(enAttente)).filter((d) => !!d);
    await chargerReferentiel(supabase);
    for (const d of gardes) if (!(await db.dab.get(d!.id))) await db.dab.put(d!);
  } catch { /* hors ligne */ }
}

export function useSynchroTechnicien(moi: string, actif: boolean) {
  const [bilan, setBilan] = useState<Bilan | null>(null);
  const [enLigne, setEnLigne] = useState(navigator.onLine);
  const [occupe, setOccupe] = useState(false);
  const attente = useLiveQuery(() => enAttenteEnvoi(moi), [moi]) ?? 0;
  const lancer = useCallback(async () => {
    if (!actif || !navigator.onLine) return;
    setOccupe(true);
    try { setBilan(await synchroniserTechnicien(supabase, moi)); } finally { setOccupe(false); }
  }, [actif, moi]);
  useEffect(() => {
    if (!actif) return;
    navigator.storage?.persist?.().catch(() => undefined);
    void lancer();
    void actualiserReferentiel();
    const r = setInterval(() => void actualiserReferentiel(), 30 * 60_000);
    const oui = () => { setEnLigne(true); void lancer(); }, non = () => setEnLigne(false);
    const visible = () => { if (document.visibilityState === 'visible') void lancer(); };
    window.addEventListener('online', oui); window.addEventListener('offline', non); document.addEventListener('visibilitychange', visible);
    const t = setInterval(() => void lancer(), 60_000);
    return () => { window.removeEventListener('online', oui); window.removeEventListener('offline', non); document.removeEventListener('visibilitychange', visible); clearInterval(t); clearInterval(r); };
  }, [actif, lancer]);
  // Une saisie part tout de suite quand il y a du réseau, une fois la frappe posée.
  useEffect(() => { if (!attente) return; const t = setTimeout(() => void lancer(), 2500); return () => clearTimeout(t); }, [attente, lancer]);
  return { bilan, enLigne, attente, occupe, lancer };
}

export default function Technicien({ moi, nom, roles, session, reconnecter, versReleve }: { moi: string; nom: string; roles: string[]; session: boolean; reconnecter: () => void; versReleve?: () => void }) {
  const [pile, setPile] = useState<Ecran[]>(() => [lire()]);
  const e = pile[pile.length - 1];
  const s = useSynchroTechnicien(moi, session);
  const refus = useLiveQuery(() => refusEnvoi(moi), [moi]) ?? [];
  const alertes = useLiveQuery(() => base.notifications.filter((n) => !n.lu_at).toArray(), []); const nonLues = alertes ?? [];
  const [menu, setMenu] = useState(false);
  const [quitter, setQuitter] = useState(false);
  useEffect(() => { localStorage.setItem(CLE, JSON.stringify(e)); window.scrollTo(0, 0); }, [e]);
  useAnnonce(alertes);
  const aller = (x: Ecran) => { setMenu(false); setPile((p) => [...p, x]); };
  const onglet = (n: Onglet) => { setMenu(false); setPile([{ n }]); };
  const retour = () => setPile((p) => (p.length > 1 ? p.slice(0, -1) : [{ n: 'appels' }]));
  const onglets = roles.includes('magasinier') ? [...ONGLETS, MAGASIN] : ONGLETS;
  const racine = onglets.some(([o]) => o === e.n);

  if (e.n === 'fiche') return <FicheIntervention key={e.id} id={e.id} retour={retour} ouvrir={(id) => aller({ n: 'fiche', id })} fini={() => { retour(); void s.lancer(); }} />;
  return (
    <div className="tech">
      <header className="tech-tete">
        {racine ? <span className="tech-nom"><LogoGbm hauteur={28} />{nom}</span> : <button className="rond" aria-label="Retour" onClick={retour}><Icone nom="retour" /></button>}
        <div className="tech-outils">
          <button className={`pastille-envoi ${!s.enLigne ? 'hors' : s.attente ? 'attente' : 'ok'}`} disabled={!s.enLigne || s.occupe} onClick={() => void s.lancer()}>
            {!s.enLigne ? `Hors ligne${s.attente ? `, ${s.attente} à envoyer` : ''}` : s.occupe ? 'Envoi…' : s.attente ? `${s.attente} à envoyer` : 'Tout est envoyé'}</button>
          <button className={`petit cloche ${nonLues.length ? 'neuf' : ''}`} onClick={() => aller({ n: 'notifs' })}>Alertes{nonLues.length > 0 && ` ${nonLues.length}`}</button>
          <button className="rond" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icone nom="menu" /></button>
          {menu && <div className="menu" role="menu">{versReleve && <button role="menuitem" onClick={versReleve}>Relevé des DAB</button>}<button role="menuitem" onClick={() => { setMenu(false); setQuitter(true); }}>Déconnexion</button></div>}
        </div>
      </header>
      {quitter && <div className="page confirmer-sortie" role="alertdialog" aria-label="Confirmer la déconnexion"><p>{s.attente ? `${s.attente} éléments ne sont pas encore envoyés. Ils restent sur la tablette. ` : ''}Se déconnecter ?</p><div className="ligne"><button onClick={() => void deconnecter()}>Me déconnecter</button><button className="secondaire" onClick={() => setQuitter(false)}>Annuler</button></div></div>}
      {(!session || s.bilan?.erreur === 'session') && s.enLigne && <p className="etat-envoi hors">Reconnectez-vous pour envoyer vos saisies. Rien n'est perdu.<button className="petit" onClick={reconnecter}>Se reconnecter</button></p>}
      {refus.length > 0 && <div className="etat-envoi hors colonne">{refus.slice(0, 5).map((r) => <p key={r.cle}>{r.texte}{r.geste !== undefined && <button className="petit" onClick={() => void base.gestes.delete(r.geste!)}>Compris</button>}{r.fiche && <button className="petit" onClick={() => aller({ n: 'fiche', id: r.fiche! })}>Voir</button>}{r.photo && <button className="petit" onClick={() => void base.photos.delete(r.photo!)}>Compris</button>}</p>)}</div>}
      <main className="page tech-page">
        {e.n === 'appels' && <Appels moi={moi} ouvrir={(id) => aller({ n: 'appel', id })} fiche={(id) => aller({ n: 'fiche', id })} nouveau={() => aller({ n: 'nouvel-appel' })} />}
        {e.n === 'nouvel-appel' && <NouvelAppel moi={moi} dabInitial={e.dab} cree={(id) => { setPile((p) => [...p.slice(0, -1), { n: 'appel', id }]); }} nouveauDab={() => aller({ n: 'nouveau-dab' })} />}
        {e.n === 'appel' && <DetailAppel id={e.id} moi={moi} fiche={(id) => aller({ n: 'fiche', id })} />}
        {e.n === 'preventif' && <Preventifs moi={moi} fiche={(id) => aller({ n: 'fiche', id })} />}
        {e.n === 'pieces' && <MesPieces />}
        {e.n === 'dab' && <ListeDab ouvrir={(id) => aller({ n: 'fiche-dab', id })} nouveau={() => aller({ n: 'nouveau-dab' })} />}
        {e.n === 'fiche-dab' && <FicheDab id={e.id} moi={moi} appel={() => aller({ n: 'nouvel-appel', dab: e.id })} fiche={(id) => aller({ n: 'fiche', id })} />}
        {e.n === 'nouveau-dab' && <NouveauDab moi={moi} cree={(id) => setPile((p) => [...p.slice(0, -1).filter((x) => x.n !== 'nouvel-appel'), { n: 'fiche-dab', id }])} />}
        {e.n === 'magasin' && (session && s.enLigne ? <Suspense fallback={<p>Chargement…</p>}><MagasinTablette moi={moi} roles={roles} /></Suspense> : <p className="bandeau-info attention">Le magasin demande du réseau : le stock doit être le même pour tous.</p>)}
        {e.n === 'notifs' && <Notifs ouvrir={(id) => aller({ n: 'appel', id })} />}
      </main>
      {racine && <nav className="tech-nav" style={{ gridTemplateColumns: `repeat(${onglets.length}, 1fr)` }} aria-label="Sections">{onglets.map(([o, l]) => <button key={o} className={e.n === o ? 'actif' : ''} aria-current={e.n === o ? 'page' : undefined} onClick={() => onglet(o)}>{l}</button>)}</nav>}
    </div>
  );
}

/** Notification du système pour chaque nouveauté, si la personne l'a autorisé. */
function useAnnonce(l: { id: number; titre: string; texte: string | null }[] | undefined) {
  const vus = useRef<Set<number> | null>(null);
  useEffect(() => {
    if (!l) return; // pas encore lu ; une liste vide est déjà une référence
    if (!vus.current) { vus.current = new Set(l.map((n) => n.id)); return; }
    for (const n of l) if (!vus.current.has(n.id)) {
      vus.current.add(n.id);
      navigator.vibrate?.([80, 60, 80]);
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') void navigator.serviceWorker?.ready.then((r) => r.showNotification(n.titre, { body: n.texte ?? '', tag: String(n.id) })).catch(() => undefined);
    }
  }, [l]);
}

function LigneAppel({ a, ouvrir }: { a: Appel; ouvrir: () => void }) {
  const symptomes = new Map(useListe('symptome'));
  return <li><button className={`ligne-dab appel ${a.priorite}`} onClick={ouvrir}>
    <LogoBanque code={a.banque_code ?? undefined} /><span className="ligne-texte"><strong>{symptomes.get(a.symptome) ?? a.symptome}</strong><span>{[a.agence ?? a.dab_code, a.ville].filter(Boolean).join(', ')}</span><Chrono a={a} /></span><EtiquetteAppel a={a} /></button></li>;
}

function Appels({ moi, ouvrir, fiche, nouveau }: { moi: string; ouvrir: (id: string) => void; fiche: (id: string) => void; nouveau: () => void }) {
  const tous = useLiveQuery(() => base.appels.toArray(), []);
  const corriger = useLiveQuery(() => base.interventions.where('statut').equals('renvoyee').filter((i) => i.technicien_id === moi).toArray(), []) ?? [];
  const enCours = useLiveQuery(() => base.interventions.where('statut').anyOf('sur_site', 'en_route').filter((i) => i.technicien_id === moi).toArray(), []) ?? [];
  const codes = new Map((useLiveQuery(() => db.dab.toArray(), []) ?? []).map((d) => [d.id, d.code]));
  if (!tous) return null;
  const ouverts = trierAppels(tous.filter((a) => OUVERTS.includes(a.statut)));
  const miens = ouverts.filter((a) => a.technicien_id === moi), aPrendre = ouverts.filter((a) => !a.technicien_id), autres = ouverts.filter((a) => a.technicien_id && a.technicien_id !== moi);
  return <>
    {[...corriger, ...enCours].map((i) => <button key={i.id} className={`reprise ${i.statut}`} onClick={() => fiche(i.id)}><span><strong>{i.statut === 'renvoyee' ? 'Fiche à corriger' : i.type === 'preventif' ? 'Préventif en cours' : 'Dépannage en cours'}</strong><small>{codes.get(i.dab_id)}{i.motif_renvoi && i.statut === 'renvoyee' && ` : ${i.motif_renvoi}`}</small></span><Icone nom="chevron" /></button>)}
    <button className="principal" onClick={nouveau}><Icone nom="plus" />Nouvel appel</button>
    <h2>Mes appels</h2>
    {miens.length ? <ul className="liste">{miens.map((a) => <LigneAppel key={a.id} a={a} ouvrir={() => ouvrir(a.id)} />)}</ul> : <Vide>Aucun appel à votre nom.</Vide>}
    <h2>À prendre</h2>
    {aPrendre.length ? <ul className="liste">{aPrendre.map((a) => <LigneAppel key={a.id} a={a} ouvrir={() => ouvrir(a.id)} />)}</ul> : <Vide>Tous les appels sont pris.</Vide>}
    {autres.length > 0 && <details className="repli"><summary>Pris par des collègues ({autres.length})</summary><ul className="liste">{autres.map((a) => <LigneAppel key={a.id} a={a} ouvrir={() => ouvrir(a.id)} />)}</ul></details>}
  </>;
}

function NouvelAppel({ moi, dabInitial, cree, nouveauDab }: { moi: string; dabInitial?: string; cree: (id: string) => void; nouveauDab: () => void }) {
  const [dab, setDab] = useState<string | null>(dabInitial ?? null);
  const [f, setF] = useState({ symptome: '', description: '', priorite: 'normale' as Priorite, a_l_arret: undefined as boolean | undefined, source: 'direct', appelant: '', ref_banque: '' });
  const doublon = useLiveQuery(async () => (dab ? (await base.appels.where('dab_id').equals(dab).toArray()).find((a) => OUVERTS.includes(a.statut)) : undefined), [dab]);
  const symptomes = useListe('symptome'), sources = useListe('source');
  const [envoi, setEnvoi] = useState(false);
  const pret = dab && f.symptome;
  const creer = (prendre: boolean) => { if (!pret || envoi) return; setEnvoi(true); void creerAppel({ ...f, dab_id: dab, a_l_arret: f.a_l_arret ?? f.symptome === 'hors_service', prendre }, moi).then(cree); };
  return <>
    <h1>Nouvel appel</h1>
    <ChoixDab libelle="Quel DAB ?" valeur={dab ?? undefined} choisir={setDab} />
    {!dab && <button type="button" className="ajout-dab" onClick={nouveauDab}>Il n'est pas dans la liste</button>}
    {doublon && <div className="bandeau-info attention"><p>Un appel est déjà ouvert sur ce DAB ({doublon.reference ?? 'pas encore envoyé'}).</p><button type="button" onClick={() => cree(doublon.id)}>Ouvrir cet appel</button></div>}
    <Pastilles libelle="Que se passe-t-il ?" options={symptomes} valeur={f.symptome} choisir={(v) => setF({ ...f, symptome: v, priorite: v === 'hors_service' && f.priorite === 'normale' ? 'haute' : f.priorite })} />
    <OuiNon libelle="Le DAB est-il à l'arrêt ?" valeur={f.a_l_arret ?? (f.symptome ? f.symptome === 'hors_service' : undefined)} enregistrer={(v) => setF({ ...f, a_l_arret: v })} />
    <Pastilles libelle="Priorité" options={Object.entries(PRIORITES)} valeur={f.priorite} choisir={(v) => setF({ ...f, priorite: v as Priorite })} />
    <Pastilles libelle="Comment l'avez-vous su ?" options={sources} valeur={f.source} choisir={(v) => setF({ ...f, source: v })} />
    <Champ libelle="Qui a appelé ?" valeur={f.appelant} enregistrer={(v) => setF((x) => ({ ...x, appelant: v }))} />
    <Champ libelle="Précisions" multi valeur={f.description} enregistrer={(v) => setF((x) => ({ ...x, description: v }))} />
    <div className="pied-actions"><button className="principal" disabled={!pret || envoi} onClick={() => creer(true)}>Créer et prendre cet appel</button><button className="secondaire large" disabled={!pret || envoi} onClick={() => creer(false)}>Créer sans le prendre</button></div>
  </>;
}

function DetailAppel({ id, moi, fiche }: { id: string; moi: string; fiche: (id: string) => void }) {
  const a = useLiveQuery(() => base.appels.get(id), [id]);
  const visites = useLiveQuery(() => base.interventions.where('appel_id').equals(id).filter((i) => i.technicien_id === moi).toArray(), [id]) ?? [];
  const personnes = new Map((useLiveQuery(() => base.personnes.toArray(), []) ?? []).map((p) => [p.id, p.nom]));
  const symptomes = new Map(useListe('symptome')), attentes = new Map(useListe('attente'));
  const demandes = useLiveQuery(() => base.gestes.toArray(), []);
  const [piece, setPiece] = useState(false);
  if (!a) return <Vide>Cet appel n'est plus sur la tablette.</Vide>;
  const mien = a.technicien_id === moi, ouvert = OUVERTS.includes(a.statut);
  const encours = visites.find((v) => v.type === 'curatif' && ['en_route', 'sur_site', 'renvoyee'].includes(v.statut));
  const visibles = visites.filter((v) => v.statut !== 'annulee');
  const demarrer = async (route: boolean) => { const i = nouvelleIntervention({ type: 'curatif', dab_id: a.dab_id, appel_id: a.id }, moi, route); await commencer(i); if (!route) { suivrePosition(i.id); fiche(i.id); } };
  const surPlace = async () => { if (encours) { await arriver(encours.id); suivrePosition(encours.id); fiche(encours.id); } else await demarrer(false); };
  return <>
    <div className="appel-tete"><LogoBanque code={a.banque_code ?? undefined} taille={64} /><div><h1>{symptomes.get(a.symptome) ?? a.symptome}</h1><p>{[a.agence, a.ville].filter(Boolean).join(', ')}</p></div></div>
    <p><EtiquetteAppel a={a} /></p><p><Chrono a={a} /></p>
    <dl className="fiche-base">
      <div><dt>DAB</dt><dd>{a.dab_code}{a.identifiant_banque && ` (${a.identifiant_banque})`}</dd></div>
      <div><dt>Appel {a.reference ?? '(pas encore envoyé)'}</dt><dd>{new Date(a.appele_at).toLocaleString('fr', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</dd></div>
      {a.technicien_id && <div><dt>Technicien</dt><dd>{mien ? 'Vous' : personnes.get(a.technicien_id) ?? 'Un collègue'}</dd></div>}
      {a.appelant && <div><dt>Appelant</dt><dd>{a.appelant}</dd></div>}
      {a.ref_banque && <div><dt>Ticket de la banque</dt><dd>{a.ref_banque}</dd></div>}
      {a.statut === 'en_attente' && <div><dt>On attend</dt><dd>{attentes.get(a.attente_motif ?? '') ?? a.attente_motif}</dd></div>}
    </dl>
    {a.description && <p>{a.description}</p>}
    {a.reprise_de && <p className="bandeau-info attention">Reprise : ce DAB a été réparé il y a peu de jours.</p>}
    {a.couverture === 'hors_contrat' && <p className="bandeau-info attention">Ce DAB n'est pas sous contrat.</p>}
    <div className="pied-actions">
      {ouvert && !a.technicien_id && <button className="principal" onClick={() => void prendreAppel(a.id, moi)}>Je prends cet appel</button>}
      {ouvert && mien && a.statut === 'en_attente' && !encours && <button className="secondaire large" onClick={() => void reprendreAppel(a.id)}>Reprendre, l'attente est finie</button>}
      {ouvert && mien && encours && encours.statut !== 'en_route' && <button className="principal" onClick={() => fiche(encours.id)}>Continuer la fiche</button>}
      {ouvert && mien && (!encours || encours.statut === 'en_route') && <button className="principal" onClick={() => void surPlace()}>Je suis arrivé</button>}
      {ouvert && mien && !encours && <button className="secondaire large" onClick={() => void demarrer(true)}>Je pars</button>}
      {ouvert && mien && <button className="large" onClick={() => setPiece(true)}>Demander une pièce</button>}
    </div>
    {piece && <DemandePiece appel={a.id} fermer={() => setPiece(false)} />}
    {visibles.length > 0 && <><h2>Visites</h2><ul className="liste">{visibles.map((v) => <li key={v.id}><button className="ligne-dab" onClick={() => fiche(v.id)}><span className="ligne-texte"><strong>{v.type === 'preventif' ? 'Préventif' : 'Dépannage'}</strong><span>{new Date(v.arrivee_at ?? v.parti_at ?? 0).toLocaleString('fr', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></span><span className={`statut ${v.statut}`}>{STATUTS_INTER[v.statut]}</span></button></li>)}</ul></>}
    {demandes?.some((g) => g.objet === a.id && !g.refus) && <p className="discret">Partira au retour du réseau.</p>}
  </>;
}

function DemandePiece({ appel, fermer }: { appel: string | null; fermer: () => void }) {
  const [pn, setPn] = useState(''); const [des, setDes] = useState(''); const [q, setQ] = useState(1); const [c, setC] = useState('');
  return <section className="point repondu"><h3>Demander une pièce</h3>
    <ChoixArticle libelle="Pièce" valeur={pn} choisir={(a) => { setPn(a?.pn ?? ''); setDes(a?.designation ?? ''); }} />
    <div className="quantite"><button type="button" aria-label="Moins" onClick={() => setQ(Math.max(1, q - 1))}>−</button><output>{q}</output><button type="button" aria-label="Plus" onClick={() => setQ(q + 1)}>+</button></div>
    <Champ libelle="Précision" valeur={c} enregistrer={setC} />
    <div className="ligne"><button className="secondaire" disabled={!pn} onClick={() => void demanderPiece({ appel_id: appel, pn, designation: des, quantite: q, commentaire: c }).then(fermer)}>Envoyer la demande</button><button onClick={fermer}>Annuler</button></div></section>;
}

function Preventifs({ moi, fiche }: { moi: string; fiche: (id: string) => void }) {
  const l = useLiveQuery(() => base.preventifs.toArray(), []);
  const [q, setQ] = useState('');
  const locales = useLiveQuery(() => base.interventions.filter((i) => i.type === 'preventif' && i.statut !== 'validee' && i.technicien_id === moi).toArray(), []) ?? [];
  if (!l) return null;
  const t = q.toLowerCase();
  const vus = l.filter((p) => ['du', 'planifie', 'en_cours'].includes(p.etat) && `${p.dab_code} ${p.agence} ${p.ville}`.toLowerCase().includes(t));
  const miens = vus.filter((p) => p.technicien_id === moi), autres = vus.filter((p) => p.technicien_id !== moi);
  const demarrer = async (dab: string, periode: string) => {
    const deja = preventifARouvrir(locales, dab, periode);
    if (deja) return fiche(deja.id);
    const i = nouvelleIntervention({ type: 'preventif', dab_id: dab }, moi); await commencer(i); suivrePosition(i.id); fiche(i.id);
  };
  const rangee = (p: (typeof l)[number]) => { const deja = preventifARouvrir(locales, p.dab_id, p.periode); return <li key={p.dab_id} className="ligne-dab"><LogoBanque code={p.banque_code} /><span className="ligne-texte"><strong>{p.agence ?? p.dab_code}</strong><span>{p.dab_code}, {p.ville}</span><span>{p.date_prevue ? `Prévu le ${jourSeul(p.date_prevue)}` : `Avant le ${jourSeul(p.periode_fin)}`}</span></span><button className="secondaire petit" onClick={() => void demarrer(p.dab_id, p.periode)}>{deja ? STATUTS_INTER[deja.statut] : 'Commencer'}</button></li>; };
  return <><h1>Préventif</h1><h2>Pour vous</h2>{miens.length ? <ul className="liste">{miens.map(rangee)}</ul> : <Vide>Aucun préventif planifié à votre nom.</Vide>}
    <h2>Tous les préventifs dus</h2><label className="recherche-zone"><Icone nom="recherche" /><input className="recherche" aria-label="Rechercher" placeholder="Agence, ville ou code" value={q} onChange={(x) => setQ(x.target.value)} /></label>
    <ul className="liste espace">{autres.slice(0, 40).map(rangee)}</ul>{autres.length > 40 && <p className="discret">{autres.length - 40} de plus : affinez la recherche.</p>}</>;
}

const STATUTS_DEMANDE: Record<string, string> = { demandee: 'Demandée', validee: 'Acceptée, au magasin', refusee: 'Refusée', servie: 'Remise', annulee: 'Annulée' };
function MesPieces() {
  const p = useLiveQuery(() => base.pieces.toArray(), []) ?? [], q = useLiveQuery(() => base.quantites.toArray(), []) ?? [], d = useLiveQuery(() => base.demandes.toArray(), []) ?? [];
  const noms = new Map((useLiveQuery(() => db.articles.toArray(), []) ?? []).map((a) => [a.pn, a.designation ?? a.pn]));
  const [demande, setDemande] = useState(false);
  const [ouvertA] = useState(() => Date.now());
  const rendre = p.filter((x) => x.statut === 'a_retourner'), main = p.filter((x) => x.statut === 'chez_technicien');
  const jours = (s: string) => Math.floor((ouvertA - Date.parse(s)) / 86400_000);
  return <><h1>Mes pièces</h1>
    <h2>À rapporter au bureau ({rendre.length})</h2>
    {rendre.length ? <ul className="liste">{rendre.map((x) => <li key={x.id} className={`ligne-dab ${jours(x.depuis) > 7 ? 'renvoyee' : ''}`}><span className="ligne-texte"><strong>{noms.get(x.pn) ?? x.pn}</strong><span>N° {x.sn}</span></span><span className="statut">{jours(x.depuis) ? `${jours(x.depuis)} j` : "Aujourd'hui"}</span></li>)}</ul> : <Vide>Rien à rapporter.</Vide>}
    <h2>En votre possession</h2>
    {main.length + q.length ? <ul className="liste">{main.map((x) => <li key={x.id} className="ligne-dab"><span className="ligne-texte"><strong>{noms.get(x.pn) ?? x.pn}</strong><span>N° {x.sn}</span></span></li>)}{q.map((x) => <li key={x.pn} className="ligne-dab"><span className="ligne-texte"><strong>{noms.get(x.pn) ?? x.pn}</strong><span>{x.pn}</span></span><span className="statut">{x.quantite}</span></li>)}</ul> : <Vide>Aucune pièce sortie à votre nom.</Vide>}
    <h2>Mes demandes</h2>{demande ? <DemandePiece appel={null} fermer={() => setDemande(false)} /> : <button className="ajout-dab" onClick={() => setDemande(true)}><Icone nom="plus" />Demander une pièce</button>}
    <ul className="liste espace">{[...d].sort((a, b) => b.demande_at.localeCompare(a.demande_at)).map((x) => <li key={x.id} className="ligne-dab"><span className="ligne-texte"><strong>{x.designation ?? x.pn}</strong><span>{x.quantite} demandée{x.quantite > 1 ? 's' : ''}{x.motif && `, ${x.motif}`}</span></span><span className="statut">{STATUTS_DEMANDE[x.statut]}</span></li>)}</ul></>;
}

function ListeDab({ ouvrir, nouveau }: { ouvrir: (id: string) => void; nouveau: () => void }) {
  const [v, setV] = useState<string | null>(null);
  return <><h1>DAB</h1><ChoixDab libelle="Rechercher un DAB" valeur={v ?? undefined} choisir={(id) => { setV(null); if (id) ouvrir(id); }} /><button className="ajout-dab" onClick={nouveau}><Icone nom="plus" />Ajouter un DAB absent de la liste</button></>;
}

type Histo = { id: string; type: string; arrivee_at: string | null; resultat: string | null; diagnostic: { module?: string; cause?: string }; statut: string; technicien_id: string };
function FicheDab({ id, moi, appel, fiche }: { id: string; moi: string; appel: () => void; fiche: (id: string) => void }) {
  const d = useLiveQuery(() => db.dab.get(id), [id]) as (Dab & { identifiant_banque?: string | null }) | undefined;
  const site = useLiveQuery(async () => (d?.site_id ? await db.sites.get(d.site_id) : undefined), [d?.site_id]);
  const modules = new Map(useListe('module')), personnes = new Map((useLiveQuery(() => base.personnes.toArray(), []) ?? []).map((p) => [p.id, p.nom]));
  const [h, setH] = useState<Histo[] | 'hors' | null>(null);
  useEffect(() => { void Promise.resolve(supabase.from('interventions').select('id, type, arrivee_at, resultat, diagnostic, statut, technicien_id').eq('dab_id', id).order('arrivee_at', { ascending: false }).limit(20)).then(({ data, error }) => setH(error ? 'hors' : (data as Histo[])), () => setH('hors')); }, [id]);
  if (!d) return <Vide>DAB introuvable.</Vide>;
  return <><h1>{d.code}</h1><dl className="fiche-base">
    {([['Agence', site?.nom ?? d.agence_saisie], ['Ville', d.ville], ['Marque et modèle', [d.marque, d.modele].filter(Boolean).join(' ')], ['Numéro de série', d.numero_serie], ['Identifiant de la banque', d.identifiant_banque]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v || 'Inconnu'}</dd></div>)}</dl>
    <button className="principal" onClick={appel}>Créer un appel sur ce DAB</button><h2>Historique</h2>
    {h === null ? <p className="discret">Chargement…</p> : h === 'hors' ? <Vide>L'historique demande du réseau.</Vide> : h.length ? <ul className="liste">{h.map((x) => <li key={x.id}><button className="ligne-dab" disabled={x.technicien_id !== moi} onClick={() => fiche(x.id)}><span className="ligne-texte"><strong>{x.type === 'preventif' ? 'Préventif' : modules.get(x.diagnostic.module ?? '') ?? 'Dépannage'}</strong><span>{x.arrivee_at && new Date(x.arrivee_at).toLocaleDateString('fr')}, {personnes.get(x.technicien_id)}</span></span><span className={`statut ${x.statut}`}>{x.resultat === 'repare' ? 'Réparé' : STATUTS_INTER[x.statut]}</span></button></li>)}</ul> : <Vide>Aucune intervention enregistrée.</Vide>}</>;
}

function NouveauDab({ moi, cree }: { moi: string; cree: (id: string) => void }) {
  const banques = useLiveQuery(() => db.banques.toArray(), []) ?? [];
  const [f, setF] = useState({ banque_id: '', ville: '', agence: '', marque: '', modele: '', numero_serie: '', identifiant_banque: '' });
  const pose = (k: keyof typeof f) => (v: string) => setF((x) => ({ ...x, [k]: v }));
  return <><h1>DAB absent de la liste</h1>
    <Pastilles libelle="Banque" options={banques.map((b) => [b.id, b.nom])} valeur={f.banque_id} choisir={pose('banque_id')} />
    <Pastilles libelle="Ville" options={VILLES_PRINCIPALES.map((v) => [v, v])} valeur={f.ville} choisir={pose('ville')} />
    <Champ libelle="Autre ville" valeur={VILLES_PRINCIPALES.includes(f.ville) ? '' : f.ville} enregistrer={pose('ville')} />
    <Champ libelle="Agence" valeur={f.agence} enregistrer={pose('agence')} />
    <Pastilles libelle="Marque" options={['Wincor', 'NCR', 'Diebold', 'GRG', 'Hyosung'].map((v) => [v, v])} valeur={f.marque} choisir={pose('marque')} />
    <Champ libelle="Modèle" valeur={f.modele} enregistrer={pose('modele')} />
    <ChampScan libelle="Numéro de série" valeur={f.numero_serie} change={pose('numero_serie')} />
    <button className="principal" disabled={!f.banque_id || f.ville.trim().length < 3 || !f.agence.trim()} onClick={() => void ajouterDab(f, moi).then(cree)}>Ajouter ce DAB</button></>;
}

function Notifs({ ouvrir }: { ouvrir: (appel: string) => void }) {
  const l = useLiveQuery(() => base.notifications.orderBy('id').reverse().toArray(), []) ?? [];
  const [perm, setPerm] = useState(typeof Notification === 'undefined' ? 'absent' : Notification.permission);
  useEffect(() => {
    const ids = l.filter((n) => !n.lu_at).map((n) => n.id);
    if (!ids.length) return;
    const t = setTimeout(() => { void base.notifications.where('id').anyOf(ids).modify({ lu_at: new Date().toISOString() }); void deposer('notifications_lues', { p_ids: ids }, 'notifications'); }, 2000);
    return () => clearTimeout(t);
  }, [l]);
  return <><h1>Notifications</h1>
    {perm === 'default' && <button className="secondaire large" onClick={() => void Notification.requestPermission().then(setPerm)}>Afficher aussi les alertes sur la tablette</button>}
    {l.length ? <ul className="liste espace">{l.map((n) => <li key={n.id}><button className={`ligne-dab ${n.lu_at ? '' : 'brouillon'}`} disabled={!n.appel_id} onClick={() => n.appel_id && ouvrir(n.appel_id)}><span className="ligne-texte"><strong>{n.titre}</strong><span>{n.texte}</span><span>{new Date(n.at).toLocaleString('fr', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</span></span></button></li>)}</ul> : <Vide>Aucune notification.</Vide>}</>;
}
