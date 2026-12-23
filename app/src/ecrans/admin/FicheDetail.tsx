import { useEffect, useState } from 'react';
import { chargerDetail, renvoyer, valider } from '../../admin/donnees';
import { tonEtat } from '../../domaine/etatPiece';
import { resumerValidation } from '../../admin/validation';
import { envoiIncomplet, verdictFiche } from '../../admin/verdict';
import { legendesPhotos } from '../../admin/photos';
import { derogations } from '../../domaine/completude';
import { changementsBase, ligneSysteme, preventifAffiche, lignePosition } from '../../admin/detail';
import { ETATS_CAMERA, ETATS_IMAGE, ETATS_LICENCE, LOGICIELS_LICENCE, tonSecurite } from '../../domaine/securite';

const libelle = (l: [string, string][], v?: string) => (v ? l.find(([k]) => k === v)?.[1] ?? v : '—');
const ETATS: Record<string, string> = { Bon: 'Bon', Use: 'Usé', A_remplacer: 'À remplacer', Absent: 'Absent' };
/** Couleur d'une ligne licence / image / caméra : rien si tout va bien. */
const tonLigne = (v?: string) => { if (!v) return ''; const t = tonSecurite(v); return t === 'ok' ? '' : t; };
const heure = (iso: string) => new Date(iso).toLocaleString('fr-FR', { timeZone: 'Africa/Brazzaville', dateStyle: 'short', timeStyle: 'short' });
const ACTIONS: Record<string, string> = { creee: 'Fiche ouverte', terminee: 'Fiche rendue par le consultant', validee: 'Validée', renvoyee: 'Renvoyée au consultant',
  corrections_appliquees: 'Base du DAB mise à jour', statut: 'Statut changé' };

export function FicheDetail({ ficheId, retour, admin, retourLibelle = '← Suivi', suivante, reste = 0 }: {
  ficheId: string; retour: () => void; admin: boolean; retourLibelle?: string; suivante?: () => void; reste?: number;
}) {
  const [d, setD] = useState<Awaited<ReturnType<typeof chargerDetail>>>();
  const [erreur, setErreur] = useState('');
  const [motif, setMotif] = useState('');
  const [agrandie, setAgrandie] = useState<string>();
  const [compteRendu, setCompteRendu] = useState<ReturnType<typeof resumerValidation>>();
  const [toutPreventif, setToutPreventif] = useState(false);
  const [renvoiOuvert, setRenvoiOuvert] = useState(false);
  const [version, setVersion] = useState(0);
  const [chargeA, setChargeA] = useState(0);
  const charger = () => setVersion((v) => v + 1);
  useEffect(() => { chargerDetail(ficheId).then((x) => { setD(x); setChargeA(Date.now()); }).catch((e) => setErreur(e.message)); }, [ficheId, version]);
  if (erreur) return <p className="page erreur">{erreur} <button onClick={retour}>Retour</button></p>;
  if (!d) return <p className="page">Chargement…</p>;
  const { fiche: f, dab } = d;
  const photo = (cible: string) => d.photos.find((p: any) => p.cible === cible);
  const vignette = (cible: string) => { const p = photo(cible); return p?.url ? <img key={cible} className="vignette" src={p.url} alt={cible} onClick={() => setAgrandie(p.url)} /> : null; };
  const agir = async (f2: () => Promise<void>) => { try { await f2(); charger(); } catch (e) { setErreur((e as Error).message); } };
  const preventif = preventifAffiche(d.items, d.reponses, toutPreventif, new Set(d.photos.map((p: any) => p.cible)));
  const toutes = legendesPhotos(d.photos, d.items);
  const exceptions = derogations({ fiche: f, reponses: d.reponses } as never, d.items);
  const incomplet = f.statut === 'terminee' ? envoiIncomplet({ fiche: f, reponses: d.reponses, etats: d.etats, pieces: d.pieces, photos: d.photos, items: d.items }) : [];
  const verdict = verdictFiche({ fiche: f, dab, signal: d.signal, reponses: d.reponses, items: d.items, doublon: d.doublon });
  const changements = changementsBase(f, dab);
  // rendue depuis plus de 2 h et toujours incomplète : ce n'est plus « en route », c'est perdu ou bloqué sur la tablette
  const ancienne = !!f.depart_at && chargeA - Date.parse(f.depart_at) > 2 * 3600_000;
  const decider = (f2: () => Promise<void>) => agir(async () => { await f2(); window.scrollTo({ top: 0 }); });
  const duree = f.depart_at ? Math.round((Date.parse(f.depart_at) - Date.parse(f.arrivee_at)) / 60000) : null;

  return (
    <div className="page large detail">
      {agrandie && <div className="loupe" onClick={() => setAgrandie(undefined)}><img src={agrandie} alt="" /></div>}
      <div className="entete"><button className="petit" onClick={retour}>{retourLibelle}</button><button className="petit" onClick={() => void charger()}>Actualiser</button><h1>{dab.code} — {dab.sites?.nom ?? dab.agence_saisie}</h1>{dab.origine === 'nouveau_a_verifier' && <span className="statut brouillon">Nouveau DAB, à vérifier</span>}</div>
      <p>Statut : <b>{({ brouillon: 'En cours', terminee: 'À valider', validee: 'Validée', renvoyee: 'Renvoyée' } as Record<string, string>)[f.statut]}</b> · Arrivée {heure(f.arrivee_at)} (heure de Brazzaville) · {duree !== null ? `${duree} min sur place` : 'non terminée'}
        {f.sans_signature && <b className="alerte"> · sans signature</b>}</p>
      {incomplet.length > 0 && (
        <div className="verdict nok" role="alert"><b>Envoi incomplet : ne validez pas encore.</b>{' '}
          {ancienne
            ? <>Ces {incomplet.length} élément{incomplet.length > 1 ? 's' : ''} ne sont toujours pas arrivés, plusieurs heures après la visite. Demandez au consultant d'ouvrir l'application avec du réseau, ou renvoyez-lui la fiche.</>
            : <>La tablette n'a pas encore tout envoyé ({incomplet.length} élément{incomplet.length > 1 ? 's' : ''}). Attendez qu'elle retrouve le réseau, puis « Actualiser ».</>}
          <ul>{incomplet.map((x) => <li key={x}>{x}</li>)}</ul></div>
      )}
      {f.statut === 'terminee' && (verdict.conforme
        ? <p className="verdict ok"><b>Conforme</b> : rien de particulier à vérifier, vous pouvez valider.</p>
        : <div className="verdict attention"><b>À vérifier : {verdict.points.length} point{verdict.points.length > 1 ? 's' : ''}</b><ul>{verdict.points.map((x) => <li key={x}>{x}</li>)}</ul></div>)}
      {suivante && (f.statut !== 'terminee'
        ? <button className="principal suivante" onClick={suivante}>{reste > 0 ? `Fiche suivante à valider (${reste})` : 'Revenir au suivi'}</button>
        : <button className="petit passer" onClick={suivante}>{reste > 0 ? `Passer : décider plus tard (${reste} autre${reste > 1 ? 's' : ''} à valider)` : 'Passer : revenir au suivi'}</button>)}
      {compteRendu && (
        <div className="bandeau-info" role="status">
          {compteRendu.appliquees}
          {compteRendu.nonAppliquees.length > 0 && <ul className="alerte">{compteRendu.nonAppliquees.map((x) => <li key={x}>À faire à la main : {x}</li>)}</ul>}
        </div>
      )}
      {f.statut !== 'terminee' && d.signal?.raisons?.length > 0 && <p className={d.signal.douteux ? 'erreur' : 'info'}>{d.signal.douteux ? '⚠ ' : ''}{d.signal.raisons.join(' · ')}</p>}

      {f.statut !== 'terminee' && exceptions.length > 0 && <div className="bandeau-info attention"><b>Exceptions acceptées sur le terrain</b><ul>{exceptions.map((x) => <li key={x}>{x}</li>)}</ul></div>}
      <h2>1. Identification — base / relevé</h2>
      <table className="tableau"><tbody>
        <tr><td>N° de série</td><td>{dab.numero_serie ?? '—'}</td><td><b>{f.identification.numero_serie}</b></td></tr>
        <tr><td>Modèle</td><td>{dab.modele ?? '—'}</td><td><b>{f.identification.modele}</b></td></tr>
        {dab.code_banque && <tr><td>Code de la banque</td><td colSpan={2}><b>{dab.code_banque}</b></td></tr>}
        <tr><td>Marque</td><td>{dab.marque ?? '—'}</td><td><b>{f.identification.marque}</b></td></tr>
        {f.identification.ville && <tr><td>Ville</td><td>{dab.ville ?? '—'}</td><td><b>{f.identification.ville}</b></td></tr>}
        {f.identification.code_affiche && <tr><td>Code affiché</td><td>{dab.code}</td><td><b>{f.identification.code_affiche}</b></td></tr>}
        {f.identification.banque && <tr><td>Banque</td><td>{dab.agence_saisie?.split(' — ')[0] ?? '—'}</td><td><b>{f.identification.banque}</b></td></tr>}
        {f.identification.agence && <tr><td>Agence</td><td>{dab.sites?.nom ?? dab.agence_saisie?.split(' — ')[1] ?? '—'}</td><td><b>{f.identification.agence}</b></td></tr>}
        <tr><td>GPS</td><td>{dab.sites?.lat ? `${dab.sites.lat}, ${dab.sites.lng}` : '—'}</td><td><b>{lignePosition(f)}</b></td></tr>
      </tbody></table>
      {vignette('plaque')} {f.identification.corrections && <p>Corrections : {f.identification.corrections}</p>}

      <h2>2. Préventif</h2>
      {preventif.total === 0 ? <p className="aucun">Aucun point du préventif renseigné.</p> : <>
        {!toutPreventif && preventif.lignes.length === 0 && <p className="verdict ok">Les {preventif.total} points sont OK, sans remarque.</p>}
        {preventif.lignes.length > 0 && <table className="tableau"><tbody>{preventif.lignes.map(({ item: it, r }: any) => (
          <tr key={it.id} className={r.valeur === 'NOK' ? 'nok' : ''}><td>{it.libelle}</td><td><b>{r.valeur}</b></td><td>{r.commentaire}</td><td>{vignette(`item:${it.id}`)}</td></tr>
        ))}</tbody></table>}
        {(preventif.masques > 0 || toutPreventif) && (
          <button className="voir-releves" onClick={() => setToutPreventif((x) => !x)}>
            {toutPreventif ? 'Ne montrer que les points à regarder' : `Voir aussi les ${preventif.masques} points OK sans remarque`}</button>
        )}
      </>}

      <h2>3. État mécanique</h2>
      <table className="tableau"><tbody>{d.etats.map((e: any) => (
        <tr key={e.module} className={tonEtat(e.etat)}><td>{e.module}</td><td><b>{ETATS[e.etat]}</b></td><td>{e.commentaire}
          {d.pieces.filter((p: any) => p.module === e.module).map((p: any) => <div key={p.id}>→ {p.quantite} × {p.pn ?? p.pn_libre}</div>)}</td>
          <td>{vignette(`module:${e.module}`)}</td></tr>
      ))}</tbody></table>

      <h2>4. Système</h2>
      <p>{ligneSysteme(f.systeme ?? {})}</p>
      {f.systeme?.test_interne && <p>Test interne : {f.systeme.test_interne}</p>}
      <table className="tableau"><tbody>
        {LOGICIELS_LICENCE.map((l) => {
          const v = f.systeme.licences?.[l.cle] as string | undefined;
          return <tr key={l.cle} className={tonLigne(v)}><td>{l.nom}{l.cle === 'antivirus' && f.systeme.antivirus_nom ? ` (${f.systeme.antivirus_nom})` : ''}</td>
            <td><b>{libelle(ETATS_LICENCE, v)}</b></td></tr>;
        })}
        <tr className={tonLigne(f.systeme.image_systeme)}><td>Image système</td>
          <td><b>{libelle(ETATS_IMAGE, f.systeme.image_systeme)}</b>{f.systeme.image_detail ? ` — ${f.systeme.image_detail}` : ''}</td></tr>
        <tr className={tonLigne(f.systeme.camera)}><td>Caméra</td><td><b>{libelle(ETATS_CAMERA, f.systeme.camera)}</b></td></tr>
      </tbody></table>
      {['journal', 'antiskimming', 'licences', 'camera'].map(vignette)}

      <h2>5. Clôture</h2>
      <p>{f.cloture.gestionnaire_absent ? `Gestionnaire absent : ${f.cloture.motif_absence}` : `Gestionnaire : ${f.cloture.gestionnaire_nom}`}</p>
      {['ticket', 'signature', 'site_absent'].map(vignette)}

      <h2>Toutes les photos ({toutes.length})</h2>
      {toutes.length === 0 ? <p className="aucun">Aucune photo sur cette fiche.</p> : (
        <div className="grille-photos">{toutes.map((p) => (
          <figure key={p.cible + p.url} className="photo-grille">
            <img src={p.url} alt={p.legende} loading="lazy" onClick={() => setAgrandie(p.url)} />
            <figcaption>{p.legende}</figcaption>
          </figure>
        ))}</div>
      )}

      {d.historique.length > 0 && <><h2>Historique</h2>
      <ul>{d.historique.map((h: any) => <li key={h.id}>{heure(h.at)} — {ACTIONS[h.action] ?? h.action}{h.details?.apres ? ` → ${h.details.apres}` : ''}{h.details?.motif ? ` (${h.details.motif})` : ''}</li>)}</ul></>}

      {admin && f.statut === 'validee' && (
        <div className="barre-decision" role="region" aria-label="Réouverture">
          {renvoiOuvert ? <>
            <label>Ce que le consultant doit corriger<textarea autoFocus value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Ex. : corriger le numéro de série" /></label>
            <div className="boutons">
              <button onClick={() => setRenvoiOuvert(false)}>Annuler</button>
              <button className="principal" disabled={!motif.trim()} onClick={() => decider(async () => { await renvoyer(ficheId, motif); setRenvoiOuvert(false); })}>Rouvrir pour correction</button>
            </div>
          </> : <div className="boutons"><button onClick={() => setRenvoiOuvert(true)}>Rouvrir pour correction…</button></div>}
        </div>
      )}
      {admin && f.statut === 'terminee' && (
        // la décision reste sous la main pendant toute la lecture de la fiche
        <div className="barre-decision" role="region" aria-label="Décision">
          {renvoiOuvert ? <>
            <label>Ce que le consultant doit reprendre<textarea autoFocus value={motif} onChange={(e) => setMotif(e.target.value)} placeholder="Ex. : reprendre la photo de la plaque, illisible" /></label>
            <div className="boutons">
              <button onClick={() => setRenvoiOuvert(false)}>Annuler</button>
              <button className="principal" disabled={!motif.trim()} onClick={() => decider(async () => { await renvoyer(ficheId, motif); setRenvoiOuvert(false); })}>Renvoyer au consultant</button>
            </div>
          </> : <>
            {incomplet.length > 0 && <p className="raison">Validation possible quand la tablette aura tout envoyé.</p>}
            {incomplet.length === 0 && (verdict.doublon
              ? <p className="raison">N° de série en double avec {verdict.doublon} : la base ne sera pas modifiée tant que ce n'est pas tranché.</p>
              : changements.length > 0
                ? <div className="changements"><b>« Mettre à jour » écrira dans la base :</b><ul>{changements.map((x) => <li key={x}>{x}</li>)}</ul></div>
                : <p className="discret">Le relevé confirme la base : rien à y changer.</p>)}
            <div className="boutons">
              {changements.length > 0 && <button className="principal" disabled={incomplet.length > 0 || !!verdict.doublon}
                onClick={() => decider(async () => setCompteRendu(resumerValidation(await valider(ficheId, true), changements)))}>Valider et mettre à jour le DAB</button>}
              <button className={changements.length > 0 && !verdict.doublon ? '' : 'principal'} disabled={incomplet.length > 0}
                onClick={() => decider(async () => { await valider(ficheId, false); setCompteRendu(undefined); })}>{changements.length > 0 ? 'Valider sans toucher au DAB' : 'Valider'}</button>
              <button onClick={() => { if (incomplet.length && !motif) setMotif(`Pas reçu au bureau, à renvoyer depuis la tablette avec du réseau : ${incomplet.join(', ')}`); setRenvoiOuvert(true); }}>Renvoyer au consultant…</button>
            </div>
          </>}
        </div>
      )}
    </div>
  );
}
