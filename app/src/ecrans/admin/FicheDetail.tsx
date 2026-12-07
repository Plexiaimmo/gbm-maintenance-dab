import { useEffect, useState } from 'react';
import { chargerDetail, renvoyer, valider } from '../../admin/donnees';
import { tonEtat } from '../../domaine/etatPiece';
import { resumerValidation } from '../../admin/validation';
import { envoiIncomplet, verdictFiche } from '../../admin/verdict';
import { legendesPhotos } from '../../admin/photos';
import { derogations } from '../../domaine/completude';
import { ETATS_CAMERA, ETATS_IMAGE, ETATS_LICENCE, LOGICIELS_LICENCE, tonSecurite } from '../../domaine/securite';

const libelle = (l: [string, string][], v?: string) => (v ? l.find(([k]) => k === v)?.[1] ?? v : '—');
const ETATS: Record<string, string> = { Bon: 'Bon', Use: 'Usé', A_remplacer: 'À remplacer', Absent: 'Absent' };

export function FicheDetail({ ficheId, retour, admin, retourLibelle = '← Suivi', suivante, reste = 0 }: {
  ficheId: string; retour: () => void; admin: boolean; retourLibelle?: string; suivante?: () => void; reste?: number;
}) {
  const [d, setD] = useState<Awaited<ReturnType<typeof chargerDetail>>>();
  const [erreur, setErreur] = useState('');
  const [motif, setMotif] = useState('');
  const [agrandie, setAgrandie] = useState<string>();
  const [compteRendu, setCompteRendu] = useState<ReturnType<typeof resumerValidation>>();
  const charger = () => chargerDetail(ficheId).then(setD).catch((e) => setErreur(e.message));
  useEffect(() => { void charger(); }, [ficheId]);
  if (erreur) return <p className="page erreur">{erreur} <button onClick={retour}>Retour</button></p>;
  if (!d) return <p className="page">Chargement…</p>;
  const { fiche: f, dab } = d;
  const photo = (cible: string) => d.photos.find((p: any) => p.cible === cible);
  const Vignette = ({ cible }: { cible: string }) => { const p = photo(cible); return p?.url ? <img className="vignette" src={p.url} alt={cible} onClick={() => setAgrandie(p.url)} /> : null; };
  const agir = async (f2: () => Promise<void>) => { try { await f2(); await charger(); } catch (e) { setErreur((e as Error).message); } };
  const toutes = legendesPhotos(d.photos, d.items);
  const exceptions = derogations({ fiche: f, reponses: d.reponses } as never, d.items);
  const incomplet = f.statut === 'terminee' ? envoiIncomplet({ fiche: f, reponses: d.reponses, etats: d.etats, pieces: d.pieces, photos: d.photos, items: d.items }) : [];
  const verdict = verdictFiche({ fiche: f, dab, signal: d.signal, reponses: d.reponses, items: d.items });
  const duree = f.depart_at ? Math.round((Date.parse(f.depart_at) - Date.parse(f.arrivee_at)) / 60000) : null;

  return (
    <div className="page large detail">
      {agrandie && <div className="loupe" onClick={() => setAgrandie(undefined)}><img src={agrandie} alt="" /></div>}
      <div className="entete"><button className="petit" onClick={retour}>{retourLibelle}</button><button className="petit" onClick={() => void charger()}>Actualiser</button><h1>{dab.code} — {dab.sites?.nom ?? dab.agence_saisie}</h1>{dab.origine === 'nouveau_a_verifier' && <span className="statut brouillon">Nouveau DAB, à vérifier</span>}</div>
      <p>Statut : <b>{({ brouillon: 'En cours', terminee: 'À valider', validee: 'Validée', renvoyee: 'Renvoyée' } as Record<string, string>)[f.statut]}</b> · Arrivée {new Date(f.arrivee_at).toLocaleString('fr-FR', { timeZone: 'Africa/Brazzaville' })} · {duree !== null ? `${duree} min sur place` : 'non terminée'}
        {f.sans_signature && <b className="alerte"> · sans signature</b>}</p>
      {incomplet.length > 0 && (
        <div className="verdict nok" role="alert"><b>Envoi incomplet : ne validez pas encore.</b> La tablette n'a pas encore tout envoyé
          ({incomplet.length} élément{incomplet.length > 1 ? 's' : ''}). Attendez qu'elle retrouve le réseau, puis « Actualiser ».
          <ul>{incomplet.map((x) => <li key={x}>{x}</li>)}</ul></div>
      )}
      {f.statut === 'terminee' && incomplet.length === 0 && (verdict.conforme
        ? <p className="verdict ok"><b>Conforme</b> : rien de particulier à vérifier, vous pouvez valider.</p>
        : <div className="verdict attention"><b>À vérifier : {verdict.points.length} point{verdict.points.length > 1 ? 's' : ''}</b><ul>{verdict.points.map((x) => <li key={x}>{x}</li>)}</ul></div>)}
      {suivante && f.statut !== 'terminee' && (
        <button className="principal suivante" onClick={suivante}>{reste > 0 ? `Fiche suivante à valider (${reste})` : 'Revenir au suivi'}</button>
      )}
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
        {f.identification.ville && <tr><td>Ville (à vérifier)</td><td>{dab.ville ?? '—'}</td><td><b>{f.identification.ville}</b></td></tr>}
        {f.identification.code_affiche && <tr><td>Code affiché (à vérifier)</td><td>{dab.code}</td><td><b>{f.identification.code_affiche}</b></td></tr>}
        {f.identification.banque && <tr><td>Banque (à vérifier)</td><td>{dab.agence_saisie?.split(' — ')[0] ?? '—'}</td><td><b>{f.identification.banque}</b></td></tr>}
        {f.identification.agence && <tr><td>Agence (à vérifier)</td><td>{dab.sites?.nom ?? dab.agence_saisie?.split(' — ')[1] ?? '—'}</td><td><b>{f.identification.agence}</b></td></tr>}
        <tr><td>GPS</td><td>{dab.sites?.lat ? `${dab.sites.lat}, ${dab.sites.lng}` : '—'}</td><td><b>{f.arrivee_lat ? `${f.arrivee_lat.toFixed(5)}, ${f.arrivee_lng.toFixed(5)} (±${Math.round(f.arrivee_precision ?? 0)} m)` : f.gps_motif}</b></td></tr>
      </tbody></table>
      <Vignette cible="plaque" /> {f.identification.corrections && <p>Corrections : {f.identification.corrections}</p>}

      <h2>2. Préventif</h2>
      <table className="tableau"><tbody>{d.items.map((it: any) => {
        const r = d.reponses.find((x: any) => x.item_id === it.id);
        return r ? <tr key={it.id} className={r.valeur === 'NOK' ? 'nok' : ''}><td>{it.libelle}</td><td><b>{r.valeur}</b></td><td>{r.commentaire}</td><td><Vignette cible={`item:${it.id}`} /></td></tr> : null;
      })}</tbody></table>

      <h2>3. État mécanique</h2>
      <table className="tableau"><tbody>{d.etats.map((e: any) => (
        <tr key={e.module} className={tonEtat(e.etat)}><td>{e.module}</td><td><b>{ETATS[e.etat]}</b></td><td>{e.commentaire}
          {d.pieces.filter((p: any) => p.module === e.module).map((p: any) => <div key={p.id}>→ {p.quantite} × {p.pn ?? p.pn_libre}</div>)}</td>
          <td><Vignette cible={`module:${e.module}`} /></td></tr>
      ))}</tbody></table>

      <h2>4. Système</h2>
      <p>Windows {f.systeme.version_windows} · {f.systeme.logiciel} {f.systeme.logiciel_version} · heure {f.systeme.heure_correcte ? 'correcte' : 'INCORRECTE'} · {f.systeme.espace_disque_go} Go libres · anti-skimming : {f.systeme.antiskimming ? 'oui' : 'non'}</p>
      <p>Test interne : {f.systeme.test_interne}</p>
      <table className="tableau"><tbody>
        {LOGICIELS_LICENCE.map((l) => {
          const v = f.systeme.licences?.[l.cle] as string | undefined;
          return <tr key={l.cle} className={v ? tonSecurite(v).replace('ok', '') : ''}><td>{l.nom}{l.cle === 'antivirus' && f.systeme.antivirus_nom ? ` (${f.systeme.antivirus_nom})` : ''}</td>
            <td><b>{libelle(ETATS_LICENCE, v)}</b></td></tr>;
        })}
        <tr className={f.systeme.image_systeme ? tonSecurite(f.systeme.image_systeme).replace('ok', '') : ''}><td>Image système</td>
          <td><b>{libelle(ETATS_IMAGE, f.systeme.image_systeme)}</b>{f.systeme.image_detail ? ` — ${f.systeme.image_detail}` : ''}</td></tr>
        <tr className={f.systeme.camera ? tonSecurite(f.systeme.camera).replace('ok', '') : ''}><td>Caméra</td><td><b>{libelle(ETATS_CAMERA, f.systeme.camera)}</b></td></tr>
      </tbody></table>
      <Vignette cible="journal" /><Vignette cible="antiskimming" /><Vignette cible="licences" /><Vignette cible="camera" />

      <h2>5. Clôture</h2>
      <p>{f.cloture.gestionnaire_absent ? `Gestionnaire absent : ${f.cloture.motif_absence}` : `Gestionnaire : ${f.cloture.gestionnaire_nom}`}</p>
      <Vignette cible="ticket" /><Vignette cible="signature" /><Vignette cible="site_absent" />

      <h2>Toutes les photos ({toutes.length})</h2>
      {toutes.length === 0 ? <p className="aucun">Aucune photo sur cette fiche.</p> : (
        <div className="grille-photos">{toutes.map((p) => (
          <figure key={p.cible + p.url} className="photo-grille">
            <img src={p.url} alt={p.legende} loading="lazy" onClick={() => setAgrandie(p.url)} />
            <figcaption>{p.legende}</figcaption>
          </figure>
        ))}</div>
      )}

      <h2>Historique</h2>
      <ul>{d.historique.map((h: any) => <li key={h.id}>{new Date(h.at).toLocaleString('fr-FR', { timeZone: 'Africa/Brazzaville' })} — {h.action}{h.details?.apres ? ` → ${h.details.apres}` : ''}{h.details?.motif ? ` (${h.details.motif})` : ''}</li>)}</ul>

      {admin && f.statut === 'terminee' && (
        <div className="actions">
          <button className="principal" disabled={incomplet.length > 0} onClick={() => agir(async () => setCompteRendu(resumerValidation(await valider(ficheId, true))))}>Valider et mettre à jour le DAB (SN, modèle, marque, code, banque, agence, GPS)</button>
          <button disabled={incomplet.length > 0} onClick={() => agir(async () => { await valider(ficheId, false); setCompteRendu(undefined); })}>Valider sans modifier le DAB</button>
          <label>Motif du renvoi au consultant<textarea value={motif} onChange={(e) => setMotif(e.target.value)} /></label>
          <button disabled={!motif.trim()} onClick={() => agir(() => renvoyer(ficheId, motif))}>Renvoyer la fiche</button>
        </div>
      )}
    </div>
  );
}
