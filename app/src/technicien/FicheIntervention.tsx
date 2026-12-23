import { useMemo, useState } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import { db } from '../local/db';
import { Icone } from '../composants/Icone';
import { ChampScan } from '../composants/Scanner';
import { Champ, Choix, OuiNon } from '../ecrans/parties/Commun';
import type { ChecklistItem, Dab } from '../domaine/types';
import { base } from './base';
import { abandonner, arriver, commencer, modifier, nouvelleIntervention, rouvrir, suivrePosition, terminer } from './gestes';
import { jourSeul, manques, pointsPour } from './regles';
import { garderVersionBureau } from './synchro';
import type { Intervention, LignePiece, Resultat } from './types';
import { ChoixArticle, Pastilles, PhotoInterv, SignatureInterv, useListe, usePhotos } from './composants';

type Maj = (change: (i: Intervention) => void) => void;
const ETAPES_CURATIF = [['arrivee', 'Arrivée'], ['diagnostic', 'Diagnostic'], ['pieces', 'Travaux'], ['resultat', 'Résultat'], ['cloture', 'Clôture']] as const;
const ETAPES_PREVENTIF = [['arrivee', 'Arrivée'], ['controle', 'Contrôle'], ['pieces', 'Pièces'], ['cloture', 'Clôture']] as const;

export function FicheIntervention({ id, retour, ouvrir, fini }: { id: string; retour: () => void; ouvrir: (id: string) => void; fini: () => void }) {
  const i = useLiveQuery(() => base.interventions.get(id), [id]);
  const dab = useLiveQuery(async () => (i ? await db.dab.get(i.dab_id) : undefined), [i?.dab_id]);
  const appel = useLiveQuery(async () => (i?.appel_id ? await base.appels.get(i.appel_id) : undefined), [i?.appel_id]);
  const checklist = useLiveQuery(() => db.checklist.toArray(), []);
  const articles = useLiveQuery(() => db.articles.toArray(), []);
  const photos = usePhotos(id);
  const [etape, setEtapeBrut] = useState(() => localStorage.getItem(`technicien:etape:${id}`) ?? 'arrivee');
  // Un rechargement de la page rouvre la fiche à la même étape.
  const setEtape = (e: string) => { try { localStorage.setItem(`technicien:etape:${id}`, e); } catch { /* stockage plein : tant pis */ } setEtapeBrut(e); };
  const cibles = useMemo(() => new Set(photos.map((p) => p.cible)), [photos]);
  const points = useMemo(() => pointsPour(checklist ?? [], dab?.marque ?? null, i?.identification.modele ?? dab?.modele ?? null), [checklist, dab, i?.identification.modele]);
  if (!i) return <p className="page">Chargement…</p>;
  const reparable = (pn: string) => (articles?.find((a) => a.pn === pn) as { reparable?: boolean } | undefined)?.reparable ?? true;
  const m = manques(i, cibles, points, reparable);
  const etapes: readonly (readonly [string, string])[] = i.type === 'curatif' ? ETAPES_CURATIF : ETAPES_PREVENTIF;
  const pos = etapes.findIndex(([e]) => e === etape);
  const aller = (n: number) => { setEtape(etapes[n][0]); window.scrollTo(0, 0); };
  const lecture = ['validee', 'terminee', 'annulee'].includes(i.statut);
  if (i.statut === 'en_route') return (
    <div className="page"><h1>{dab?.code ?? appel?.dab_code ?? 'DAB'}</h1><p>Vous êtes en route depuis {i.parti_at && new Date(i.parti_at).toLocaleTimeString('fr', { hour: '2-digit', minute: '2-digit' })}.</p>
      <div className="pied-actions"><button className="principal" onClick={() => void arriver(id).then(() => suivrePosition(id))}>Je suis arrivé</button><button className="large" onClick={() => void abandonner(id).then(retour)}>Je n'y vais plus</button><button className="large" onClick={retour}>Retour</button></div></div>);
  const maj: Maj = (change) => void modifier(id, change);

  return (
    <div className="fiche inter">
      <div className="fiche-entete">
        <div className="fiche-haut">
          <button className="rond" aria-label="Retour" onClick={retour}><Icone nom="retour" /></button>
          <div className="fiche-titre"><strong>{dab?.code ?? appel?.dab_code ?? 'DAB'}</strong><span>{i.type === 'curatif' ? `Dépannage ${appel?.reference ?? ''}` : 'Préventif'}</span></div>
          {!lecture && <div className="fiche-compte"><b className={m.length ? '' : 'pret'}>{m.length}</b><span>à compléter</span></div>}
        </div>
        <div className="rail" style={{ gridTemplateColumns: `repeat(${etapes.length}, minmax(0, 1fr))` }}>
          {etapes.map(([e, l], n) => {
            const reste = m.filter((x) => x.etape === e).length;
            return <button key={e} className={`rail-etape ${e === etape ? 'actif' : ''} ${reste ? '' : 'fini'}`} aria-current={e === etape ? 'step' : undefined} onClick={() => aller(n)}><span className="rail-nom">{l}</span><span className="rail-etat">{lecture ? '' : reste ? `${reste} à faire` : 'OK'}</span></button>;
          })}
        </div>
      </div>
      {i.motif_renvoi && !lecture && <p className="bandeau-info alerte">À corriger : {i.motif_renvoi}</p>}
      {i.sync === 'refuse' && <div className="bandeau-info alerte"><p>{i.refus} Votre saisie est gardée et le bureau peut la lire. Appelez votre superviseur si elle est importante.</p>{!!i.refus && /^(Fiche|Visite)/.test(i.refus) && <button type="button" className="petit" onClick={() => void garderVersionBureau(id).then(retour)}>Prendre la version du bureau</button>}</div>}
      {lecture && <div className="fiche-contenu"><p className="bandeau-info">{i.statut === 'annulee' ? `Visite annulée${i.motif_annulation ? ` : ${i.motif_annulation}` : ''}.` : i.statut === 'validee' ? 'Fiche validée par un superviseur.' : 'Fiche terminée, en attente de validation.'}</p>
        {i.statut === 'terminee' && <button className="secondaire large" onClick={() => void rouvrir(id)}>Rouvrir pour corriger</button>}</div>}
      <fieldset className="fiche-contenu" disabled={lecture}>
        {etape === 'arrivee' && <Arrivee i={i} maj={maj} dab={dab} />}
        {etape === 'diagnostic' && <Diagnostic i={i} maj={maj} />}
        {etape === 'controle' && <Controle i={i} maj={maj} points={points} />}
        {etape === 'pieces' && <Travaux i={i} maj={maj} reparable={reparable} />}
        {etape === 'resultat' && <ResultatVisite i={i} maj={maj} />}
        {etape === 'cloture' && <Cloture i={i} maj={maj} preventifDu={i.type === 'curatif'} ouvrir={ouvrir} />}
        {etape === 'cloture' && !lecture && m.length > 0 && (
          <div className="recap"><h2>Il reste à compléter</h2>
            {m.map((x) => <button key={x.etape + x.texte} type="button" className="manque" onClick={() => { setEtape(x.etape); window.scrollTo(0, 0); }}>{x.texte}<Icone nom="chevron" taille={18} /></button>)}</div>
        )}
      </fieldset>
      {!lecture && (
        <div className="barre-pouce">
          <button className="pouce-nav" disabled={pos <= 0} onClick={() => aller(pos - 1)}>Précédent</button>
          <button className={`pouce-terminer ${m.length ? '' : 'pret'}`} disabled={m.length > 0 && etape === 'cloture'} onClick={() => { if (m.length) aller(etapes.length - 1); else void terminer(id).then(() => { localStorage.removeItem(`technicien:etape:${id}`); fini(); }); }}>Terminer{m.length > 0 && <small>{m.length} à compléter</small>}</button>
          <button className="pouce-nav suivant" disabled={pos >= etapes.length - 1} onClick={() => aller(pos + 1)}>Suivant</button>
        </div>
      )}
    </div>
  );
}

const FRAUDE = [['lecteur', 'Faux lecteur de carte ?'], ['camera', 'Caméra cachée ?'], ['clavier', 'Faux clavier ?'], ['capot', 'Capot ou ports forcés ?']] as const;
function Arrivee({ i, maj, dab }: { i: Intervention; maj: Maj; dab?: Dab & { identifiant_banque?: string | null } }) {
  const suspect = !!i.fraude.suspect;
  const [detail, setDetail] = useState(suspect);
  const collegues = useLiveQuery(() => base.personnes.filter((p) => p.actif && p.roles.includes('technicien') && p.id !== i.technicien_id).toArray(), [i.technicien_id]) ?? [];
  if (i.liee_a) return <p className="bandeau-info">Même visite que le dépannage : arrivée, contrôles et signature sont déjà sur la fiche de dépannage.</p>;
  return <>
    <PhotoInterv id={i.id} cible="arrivee" libelle="Photo du DAB à l'arrivée" />
    <p className="discret">{i.arrivee_at && `Arrivée à ${new Date(i.arrivee_at).toLocaleTimeString('fr', { hour: '2-digit', minute: '2-digit' })}. `}{i.arrivee_lat ? `Position relevée à ${Math.round(i.arrivee_precision ?? 0)} m près.` : i.gps_motif ? 'Position non disponible, vous pouvez continuer.' : 'Recherche de la position…'}</p>
    <section className="point repondu"><h3>Contrôle anti-fraude</h3>
      {!Object.keys(i.fraude).length && <button type="button" className="tout-ok" onClick={() => maj((x) => { x.fraude = { lecteur: false, camera: false, clavier: false, capot: false, suspect: false }; })}>Rien de suspect</button>}
      {!detail && <><p className={Object.keys(i.fraude).length ? 'ok' : 'consigne'}>{Object.keys(i.fraude).length ? 'Rien de suspect' : 'Lecteur, caméra, clavier, capot : regardez avant de toucher.'}</p><button type="button" className="rep-na" onClick={() => setDetail(true)}>Quelque chose est suspect</button></>}
      {detail && FRAUDE.map(([c, l]) => <OuiNon key={c} libelle={l} valeur={i.fraude[c]} enregistrer={(v) => maj((x) => { x.fraude[c] = v; x.fraude.suspect = FRAUDE.some(([k]) => x.fraude[k]); })} />)}
      {suspect && <><p className="bandeau-info alerte">Ne touchez à rien. Les superviseurs sont alertés dès l'envoi de la fiche.</p><PhotoInterv id={i.id} cible="fraude" libelle="Photo de ce qui est suspect" /></>}
    </section>
    <section className="point repondu"><h3>Coffre</h3>
      <OuiNon libelle="Le coffre a-t-il été ouvert ?" valeur={i.coffre.ouvert} enregistrer={(v) => maj((x) => { x.coffre = v ? { ...x.coffre, ouvert: true } : { ouvert: false }; })} />
      {i.coffre.ouvert && <>
        <Champ libelle="Témoin de la banque" valeur={i.coffre.temoin} enregistrer={(v) => maj((x) => { x.coffre.temoin = v; })} />
        <Champ libelle="Sa fonction" valeur={i.coffre.fonction} enregistrer={(v) => maj((x) => { x.coffre.fonction = v; })} />
        {!i.coffre.temoin && <Champ libelle="Sans témoin, pourquoi ?" valeur={i.coffre.sans_temoin} enregistrer={(v) => maj((x) => { x.coffre.sans_temoin = v; })} />}
        <PhotoInterv id={i.id} cible="scelles" libelle="Photo des scellés des cassettes" />
      </>}
    </section>
    <details className="repli"><summary>Corriger l'identité du DAB</summary>
      <Champ libelle="Identifiant de la banque" aide={dab?.identifiant_banque ? `Connu : ${dab.identifiant_banque}` : 'Imprimé sur le ticket de test'} valeur={i.identification.identifiant_banque} enregistrer={(v) => maj((x) => { x.identification.identifiant_banque = v; })} clavier="sn" />
      <ChampScan libelle="Numéro de série du DAB" aide={dab?.numero_serie ? `Connu : ${dab.numero_serie}` : undefined} valeur={i.identification.numero_serie ?? ''} change={(v) => maj((x) => { x.identification.numero_serie = v; })} />
      <Champ libelle="Modèle" aide={dab?.modele ? `Connu : ${dab.modele}` : undefined} valeur={i.identification.modele} enregistrer={(v) => maj((x) => { x.identification.modele = v; })} />
    </details>
    {collegues.length > 0 && <details className="repli"><summary>Venu avec un collègue</summary>
      <Pastilles multiple libelle="Accompagnants" options={collegues.map((c) => [c.id, c.nom])} valeur={i.accompagnants} choisir={(c) => maj((x) => { x.accompagnants = x.accompagnants.includes(c) ? x.accompagnants.filter((y) => y !== c) : [...x.accompagnants, c]; })} /></details>}
    {!i.termine_at && <details className="repli"><summary>Fiche ouverte par erreur</summary><p>La visite sera annulée et l'appel restera à votre nom.</p><button type="button" className="retirer" onClick={() => void abandonner(i.id)}>Annuler cette visite</button></details>}
  </>;
}

function Diagnostic({ i, maj }: { i: Intervention; maj: Maj }) {
  return <>
    <Pastilles libelle="Module en cause" options={useListe('module')} valeur={i.diagnostic.module} choisir={(v) => maj((x) => { x.diagnostic.module = v; })} />
    <Pastilles libelle="Cause" options={useListe('cause')} valeur={i.diagnostic.cause} choisir={(v) => maj((x) => { x.diagnostic.cause = v; })} />
    <Champ libelle="Code erreur affiché" aide="S'il y en a un" valeur={i.diagnostic.code} enregistrer={(v) => maj((x) => { x.diagnostic.code = v; })} clavier="sn" />
    <Champ libelle="Observation" aide="Le micro du clavier permet de dicter" multi valeur={i.diagnostic.observation} enregistrer={(v) => maj((x) => { x.diagnostic.observation = v; })} />
  </>;
}

function Controle({ i, maj, points }: { i: Intervention; maj: Maj; points: ChecklistItem[] }) {
  const rep = new Map(i.reponses.map((r) => [r.item_id, r]));
  const poser = (ids: string[], valeur: 'OK' | 'NOK' | 'NA') => maj((x) => { x.reponses = [...x.reponses.filter((r) => !ids.includes(r.item_id)), ...ids.map((item_id) => ({ item_id, valeur, commentaire: rep.get(item_id)?.commentaire }))]; });
  const groupes = [...new Set(points.map((p) => p.module ?? 'Général'))];
  return <>{groupes.map((g) => {
    const l = points.filter((p) => (p.module ?? 'Général') === g), sans = l.filter((p) => !rep.has(p.id));
    return <section key={g}>
      <h2 className="groupe-titre">{g}<span className={`compte ${sans.length ? '' : 'fini'}`}>{l.length - sans.length} / {l.length}</span></h2>
      {sans.length > 1 && <button type="button" className="tout-ok" onClick={() => poser(sans.map((p) => p.id), 'OK')}>Tout est OK ({sans.length})</button>}
      {l.map((p) => { const r = rep.get(p.id); return (
        <div key={p.id} className={`point ${r ? 'repondu' : ''} ${r?.valeur === 'NOK' ? 'nok' : ''}`}>
          <h3>{p.libelle}</h3>{p.consigne && <p className="consigne">{p.consigne}</p>}
          <div className="reponse">{(['OK', 'NOK'] as const).map((v) => <button key={v} type="button" aria-pressed={r?.valeur === v} className={`rep ${v.toLowerCase()} ${r?.valeur === v ? 'actif' : ''}`} onClick={() => poser([p.id], v)}>{v === 'OK' ? 'OK' : 'Pas OK'}</button>)}</div>
          {!p.obligatoire && <button type="button" className={`rep-na ${r?.valeur === 'NA' ? 'actif' : ''}`} onClick={() => poser([p.id], 'NA')}>Ne s'applique pas</button>}
          {r?.valeur === 'NOK' && <><Champ libelle="Ce qui ne va pas" valeur={r.commentaire ?? ''} enregistrer={(t) => maj((x) => { const y = x.reponses.find((z) => z.item_id === p.id); if (y) y.commentaire = t; })} /><PhotoInterv id={i.id} cible={`item:${p.id}`} libelle="Photo du défaut" /></>}
        </div>); })}
    </section>;
  })}</>;
}

function Travaux({ i, maj, reparable }: { i: Intervention; maj: Maj; reparable: (pn: string) => boolean }) {
  const [ajout, setAjout] = useState(false);
  const remedes = useListe('remede'), motifs = useListe('non_retour');
  return <>
    {i.type === 'curatif' && <Pastilles multiple libelle="Ce que vous avez fait" options={remedes} valeur={i.travaux.remedes ?? []} choisir={(c) => maj((x) => { const l = x.travaux.remedes ?? []; x.travaux.remedes = l.includes(c) ? l.filter((y) => y !== c) : [...l, c]; })} />}
    <h2>Pièces</h2>
    {i.pieces.map((p) => <LigneSaisie key={p.id} i={i} p={p} maj={maj} motifs={motifs} reparable={reparable} />)}
    {!i.pieces.length && !ajout && <p className="discret">Aucune pièce changée.</p>}
    {ajout ? <NouvellePiece i={i} maj={maj} fermer={() => setAjout(false)} /> : <button type="button" className="ajout-dab" onClick={() => setAjout(true)}><Icone nom="plus" />Pièce changée</button>}
    {i.type === 'preventif' && <EtatModules i={i} maj={maj} />}
    <details className="repli"><summary>Logiciel et compteurs</summary>
      <Champ libelle="Logiciel installé ou mis à jour" valeur={i.travaux.logiciel} enregistrer={(v) => maj((x) => { x.travaux.logiciel = v; })} />
      <Champ libelle="Compteur de transactions" chiffres clavier="nombre" valeur={i.travaux.compteur_transactions} enregistrer={(v) => maj((x) => { x.travaux.compteur_transactions = v; })} />
      <Champ libelle="Billets distribués" chiffres clavier="nombre" valeur={i.travaux.compteur_billets} enregistrer={(v) => maj((x) => { x.travaux.compteur_billets = v; })} />
    </details>
  </>;
}

const ETATS_MODULE: ['Bon' | 'Use' | 'A_remplacer' | 'Absent', string][] = [['Bon', 'Bon'], ['Use', 'Usé'], ['A_remplacer', 'À remplacer'], ['Absent', 'Absent']];
function EtatModules({ i, maj }: { i: Intervention; maj: Maj }) {
  const modules = useListe('module').filter(([c]) => c !== 'autre');
  const sans = modules.filter(([c]) => !i.modules[c]);
  return <details className="repli"><summary>État des modules ({modules.length - sans.length} sur {modules.length})</summary>
    {sans.length > 1 && <button type="button" className="tout-ok" onClick={() => maj((x) => { for (const [c] of sans) x.modules[c] = 'Bon'; })}>Tous les autres sont bons</button>}
    {modules.map(([c, l]) => <Pastilles key={c} libelle={l} options={ETATS_MODULE} valeur={i.modules[c]} choisir={(v) => maj((x) => { x.modules[c] = v as 'Bon'; })} />)}</details>;
}

/** Pose : d'abord les pièces que le technicien a en main, un seul toucher suffit. */
function NouvellePiece({ i, maj, fermer }: { i: Intervention; maj: Maj; fermer: () => void }) {
  const enMain = useLiveQuery(() => base.pieces.where('statut').equals('chez_technicien').toArray(), []) ?? [];
  const quantites = useLiveQuery(() => base.quantites.toArray(), []) ?? [];
  const noms = new Map((useLiveQuery(() => db.articles.toArray(), []) ?? []).map((a) => [a.pn, a.designation ?? a.pn]));
  const [mode, setMode] = useState<'main' | 'autre' | 'retrait'>('main');
  const deja = new Set(i.pieces.map((p) => p.pose_sn));
  const ajouter = (p: Partial<LignePiece>) => { maj((x) => { x.pieces.push({ id: crypto.randomUUID(), source: 'stock', ...p }); }); fermer(); };
  const dispo = enMain.filter((p) => !deja.has(p.sn));
  return (
    <section className="point repondu">
      <h3>Quelle pièce avez-vous posée ?</h3>
      {mode === 'main' && <>
        <ul className="propositions">
          {dispo.map((p) => <li key={p.id}><button type="button" onClick={() => ajouter({ pose_pn: p.pn, pose_sn: p.sn })}>{noms.get(p.pn) ?? p.pn}<small>N° {p.sn}</small></button></li>)}
          {quantites.filter((q) => q.quantite > 0).map((q) => <li key={q.pn}><button type="button" onClick={() => ajouter({ pose_pn: q.pn, pose_quantite: 1, motif_non_retour: 'aucune' })}>{noms.get(q.pn) ?? q.pn}<small>{q.quantite} en votre possession</small></button></li>)}
        </ul>
        {!dispo.length && !quantites.length && <p className="discret">Aucune pièce sortie à votre nom.</p>}
        <button type="button" className="large" onClick={() => setMode('autre')}>Une autre pièce</button>
        <button type="button" className="large" onClick={() => ajouter({ retrait_pn: '' })}>Retirée seulement, rien de posé</button>
      </>}
      {mode === 'autre' && <ChoixArticle libelle="Référence de la pièce posée" choisir={(a) => a && ajouter({ pose_pn: a.pn })} />}
      <button type="button" className="large" onClick={fermer}>Annuler</button>
    </section>
  );
}

function LigneSaisie({ i, p, maj, motifs, reparable }: { i: Intervention; p: LignePiece; maj: Maj; motifs: [string, string][]; reparable: (pn: string) => boolean }) {
  const pn = p.pose_pn || p.retrait_pn || '';
  const article = useLiveQuery(async () => (pn ? await db.articles.get(pn) : undefined), [pn]) as { designation?: string | null; serialise?: boolean } | undefined;
  const change = (f: (l: LignePiece) => void) => maj((x) => { const l = x.pieces.find((y) => y.id === p.id); if (l) f(l); });
  if (p.applique_at) return <section className="point repondu"><h3>{article?.designation ?? pn}</h3><p className="discret">{p.pose_sn && `Posée : n° ${p.pose_sn}. `}{p.retrait_sn && `Retirée : n° ${p.retrait_sn}. `}Déjà enregistrée au stock.</p></section>;
  const serie = article?.serialise ?? true;
  const pose = !!p.pose_pn;
  return (
    <section className="point repondu piece-saisie">
      <h3>{article?.designation ?? (pn || 'Pièce retirée')}</h3>{pn && <p className="consigne">{pn}</p>}
      {pose && !serie && <div className="quantite"><button type="button" aria-label="Moins" onClick={() => change((l) => { l.pose_quantite = Math.max(1, (l.pose_quantite ?? 1) - 1); })}>−</button><output>{p.pose_quantite ?? 1}</output><button type="button" aria-label="Plus" onClick={() => change((l) => { l.pose_quantite = (l.pose_quantite ?? 1) + 1; })}>+</button></div>}
      {pose && serie && <ChampScan libelle="N° de série de la pièce posée" valeur={p.pose_sn ?? ''} change={(v) => change((l) => { l.pose_sn = v; })} />}
      {pose && serie && <Choix libelle="D'où vient-elle ?" options={[['stock', 'Du magasin'], ['autre_dab', "D'un autre DAB"]]} valeur={p.source} choisir={(v) => change((l) => { l.source = v as 'stock'; if (v === 'stock') l.source_dab_id = null; })} />}
      {p.source === 'autre_dab' && <ChoixDab libelle="Prélevée sur" valeur={p.source_dab_id ?? undefined} choisir={(d) => change((l) => { l.source_dab_id = d; })} sauf={i.dab_id} />}
      {(!pose || reparable(p.pose_pn!)) && <>
        {!pose && <ChoixArticle libelle="Référence de la pièce retirée" valeur={p.retrait_pn} choisir={(a) => change((l) => { l.retrait_pn = a?.pn ?? ''; })} />}
        {!p.motif_non_retour && !p.retrait_illisible && <ChampScan libelle="N° de série de la pièce retirée" aide="Elle sera à rapporter au bureau" valeur={p.retrait_sn ?? ''} change={(v) => change((l) => { l.retrait_sn = v; })} />}
        {!p.retrait_sn && !p.motif_non_retour && <button type="button" className={`pastille-choix ${p.retrait_illisible ? 'actif' : ''}`} aria-pressed={!!p.retrait_illisible} onClick={() => change((l) => { l.retrait_illisible = !l.retrait_illisible; })}>Numéro illisible</button>}
        {p.retrait_illisible && <PhotoInterv id={i.id} cible={`piece:${p.id}`} libelle="Photo de la pièce retirée" />}
        {pose && !p.retrait_sn && !p.retrait_illisible && <Pastilles libelle="Sinon, pourquoi ne revient-elle pas ?" options={motifs} valeur={p.motif_non_retour} choisir={(v) => change((l) => { l.motif_non_retour = l.motif_non_retour === v ? undefined : v; })} />}
      </>}
      <button type="button" className="retirer" onClick={() => maj((x) => { x.pieces = x.pieces.filter((y) => y.id !== p.id); })}>Enlever cette ligne</button>
    </section>
  );
}

const RESULTATS: [Resultat, string, string][] = [['repare', 'Réparé', 'ok'], ['attente', 'En attente', 'attention'], ['hors_gbm', 'Hors GBM', ''], ['non_repare', 'Non réparé', 'nok']];
function ResultatVisite({ i, maj }: { i: Intervention; maj: Maj }) {
  const attente = useListe('attente'), hors = useListe('hors_gbm');
  return <>
    <div className="resultats" role="radiogroup" aria-label="Résultat de la visite">
      {RESULTATS.map(([c, l, t]) => <button key={c} type="button" role="radio" aria-checked={i.resultat === c} className={`resultat ${t} ${i.resultat === c ? 'actif' : ''}`} onClick={() => maj((x) => { if (x.resultat !== c) { x.resultat = c; x.resultat_motif = null; x.test_ok = null; } })}>{l}</button>)}
    </div>
    {i.resultat === 'repare' && <><OuiNon libelle="Le test de fonctionnement est-il bon ?" valeur={i.test_ok ?? undefined} enregistrer={(v) => maj((x) => { x.test_ok = v; })} />
      {i.test_ok === false && <p className="bandeau-info attention">Si le test échoue, le DAB n'est pas réparé : choisissez un autre résultat.</p>}
      <PhotoInterv id={i.id} cible="apres" libelle="Photo du DAB en service" /></>}
    {i.resultat === 'attente' && <Pastilles libelle="On attend quoi ?" options={attente} valeur={i.resultat_motif} choisir={(v) => maj((x) => { x.resultat_motif = v; })} />}
    {i.resultat === 'hors_gbm' && <><Pastilles libelle="Cause, hors de la responsabilité de GBM" options={hors} valeur={i.resultat_motif} choisir={(v) => maj((x) => { x.resultat_motif = v; })} /><PhotoInterv id={i.id} cible="hors_gbm" libelle="Photo de la cause" /></>}
    {i.resultat === 'non_repare' && <Champ libelle="Pourquoi faut-il revenir ?" multi valeur={i.resultat_motif ?? ''} enregistrer={(v) => maj((x) => { x.resultat_motif = v; })} />}
  </>;
}

function Cloture({ i, maj, preventifDu, ouvrir }: { i: Intervention; maj: Maj; preventifDu: boolean; ouvrir: (id: string) => void }) {
  const motifs = useListe('sans_signature');
  const du = useLiveQuery(() => base.preventifs.get(i.dab_id), [i.dab_id]);
  const liee = useLiveQuery(() => base.interventions.filter((x) => x.liee_a === i.id).first(), [i.id]);
  if (i.liee_a) return <p className="bandeau-info">La signature de la fiche de dépannage vaut pour les deux.</p>;
  return <>
    {preventifDu && (liee || (du && ['du', 'planifie'].includes(du.etat))) && (
      <div className="bandeau-info attention preventif-du"><p>{liee ? 'Un préventif est commencé pendant cette visite.' : `Le préventif de ce DAB est dû avant le ${jourSeul(du!.periode_fin)}. Profitez de la visite.`}</p>
        <button type="button" onClick={() => { if (liee) { ouvrir(liee.id); return; } const n = nouvelleIntervention({ type: 'preventif', dab_id: i.dab_id, appel_id: i.appel_id, liee_a: i.id }, i.technicien_id); void commencer(n).then(() => ouvrir(n.id)); }}>{liee ? 'Ouvrir le préventif' : 'Faire le préventif'}</button></div>)}
    <Champ libelle="Nom du signataire" valeur={i.cloture.nom} enregistrer={(v) => maj((x) => { x.cloture.nom = v; })} />
    <Champ libelle="Sa fonction" valeur={i.cloture.fonction} enregistrer={(v) => maj((x) => { x.cloture.fonction = v; })} />
    <SignatureInterv id={i.id} />
    <PhotoInterv id={i.id} cible="tampon" libelle="Photo du tampon, si disponible" />
    <Pastilles libelle="Pas de signature possible ?" options={motifs} valeur={i.cloture.motif_absence} choisir={(v) => maj((x) => { x.cloture.motif_absence = x.cloture.motif_absence === v ? undefined : v; })} />
  </>;
}

export function ChoixDab({ libelle, valeur, choisir, sauf }: { libelle: string; valeur?: string; choisir: (id: string | null) => void; sauf?: string }) {
  const [q, setQ] = useState('');
  const choisi = useLiveQuery(async () => (valeur ? await db.dab.get(valeur) : undefined), [valeur]);
  const props = useLiveQuery(async () => {
    const sites = new Map((await db.sites.toArray()).map((s) => [s.id, s]));
    const mots = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!mots.length) return [];
    return (await db.dab.toArray()).filter((d) => d.id !== sauf && (d as { actif?: boolean }).actif !== false).map((d) => ({ d, nom: d.site_id ? sites.get(d.site_id)?.nom : d.agence_saisie }))
      .filter(({ d, nom }) => { const t = `${d.code} ${nom ?? ''} ${d.ville ?? ''} ${d.numero_serie ?? ''} ${(d as { identifiant_banque?: string }).identifiant_banque ?? ''}`.toLowerCase(); return mots.every((m) => t.includes(m)); }).slice(0, 8);
  }, [q, sauf]) ?? [];
  if (valeur) return <div className="champ"><p className="champ-libelle">{libelle}</p><p className="piece-choisie"><strong>{choisi?.code ?? '…'}</strong><button type="button" className="petit" onClick={() => choisir(null)}>Changer</button></p></div>;
  return (
    <div className="champ">
      <ChampScan libelle={libelle} aide="Code, agence, identifiant de la banque, ou QR du DAB" valeur={q} change={(v) => setQ(v.replace(/^GBM-DAB:/, ''))} />
      <ul className="propositions">{props.map(({ d, nom }) => <li key={d.id}><button type="button" onClick={() => choisir(d.id)}>{d.code}<small>{[nom, d.ville].filter(Boolean).join(', ')}</small></button></li>)}</ul>
    </div>
  );
}
