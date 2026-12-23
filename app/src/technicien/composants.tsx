import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useLiveQuery } from 'dexie-react-hooks';
import SignaturePad from 'signature_pad';
import { db } from '../local/db';
import type { Article } from '../domaine/types';
import { preparerPhoto } from '../photos/capture';
import { base } from './base';
import { garderPhoto } from './gestes';
import { chrono, PRIORITES, STATUTS_APPEL } from './regles';
import type { Appel } from './types';

export function usePhotos(id: string) {
  return useLiveQuery(() => base.photos.where('intervention_id').equals(id).toArray(), [id]) ?? [];
}
export function useListe(type: string): [string, string][] {
  return (useLiveQuery(() => base.listes.where('type').equals(type).sortBy('ordre'), [type]) ?? []).map((l) => [l.code, l.libelle]);
}
export function useHorloge(ms = 30_000) {
  const [t, setT] = useState(() => Date.now());
  useEffect(() => { const x = setInterval(() => setT(Date.now()), ms); return () => clearInterval(x); }, [ms]);
  return t;
}

export function PhotoInterv({ id, cible, libelle }: { id: string; cible: string; libelle: string }) {
  const entree = useRef<HTMLInputElement>(null);
  const [etat, setEtat] = useState<'' | 'encours' | 'erreur'>('');
  const photo = useLiveQuery(() => base.photos.where({ intervention_id: id, cible }).first(), [id, cible]);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!photo?.donnees) { setUrl(undefined); return; }
    const u = URL.createObjectURL(new Blob([photo.donnees], { type: photo.type }));
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [photo?.donnees, photo?.type]);
  async function choisi(f?: File) {
    if (!f) return;
    setEtat('encours');
    try { await garderPhoto(id, cible, await preparerPhoto(f, new Date())); setEtat(''); } catch { setEtat('erreur'); }
    if (entree.current) entree.current.value = '';
  }
  return (
    <div className={`tuile-photo ${photo ? 'faite' : 'a-faire'}`}>
      <input ref={entree} type="file" accept="image/*" capture="environment" hidden data-cible={cible} onChange={(e) => void choisi(e.target.files?.[0])} />
      <button type="button" className="tuile-bouton" disabled={etat === 'encours'} onClick={() => entree.current?.click()}>
        {url ? <img src={url} alt="" className="tuile-image" /> : <svg className="tuile-icone" viewBox="0 0 24 24" aria-hidden><path d="M4 8h3l2-3h6l2 3h3v11H4z" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinejoin="round" /><circle cx="12" cy="13" r="3.6" fill="none" stroke="currentColor" strokeWidth="1.8" /></svg>}
        <span className="tuile-texte">{etat === 'encours' ? 'Enregistrement…' : photo ? `${libelle} : reprendre` : libelle}</span>
      </button>
      {etat === 'erreur' && <p className="erreur">La photo n'a pas pu être enregistrée, réessayez.</p>}
    </div>
  );
}

export function SignatureInterv({ id }: { id: string }) {
  const toile = useRef<HTMLCanvasElement>(null);
  const pad = useRef<SignaturePad>(null);
  const [vide, setVide] = useState(true);
  const existante = useLiveQuery(() => base.photos.where({ intervention_id: id, cible: 'signature' }).first(), [id]);
  useEffect(() => {
    const c = toile.current!, r = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * r; c.height = c.offsetHeight * r;
    c.getContext('2d')!.scale(r, r);
    const p = new SignaturePad(c, { backgroundColor: '#fff' });
    p.addEventListener('endStroke', () => setVide(p.isEmpty()));
    pad.current = p;
    return () => p.off();
  }, []);
  async function valider() {
    const blob = await (await fetch(pad.current!.toDataURL('image/png'))).blob();
    await garderPhoto(id, 'signature', { blob, prise_at: null, prise_tablette_at: new Date() });
  }
  return (
    <div className="signature">
      <p className="champ-libelle">Signature</p>
      {existante && <p className="ok">Signature enregistrée</p>}
      <canvas ref={toile} className="toile-signature" />
      <div className="segments">
        <button type="button" className="segment" onClick={() => { pad.current?.clear(); setVide(true); }}>Effacer</button>
        <button type="button" className="segment action" disabled={vide} onClick={() => void valider()}>Valider la signature</button>
      </div>
    </div>
  );
}

/** Choix dans une liste de l'application, en pastilles. */
export function Pastilles({ libelle, options, valeur, choisir, multiple = false }: { libelle: string; options: [string, string][]; valeur?: string | string[] | null; choisir: (v: string) => void; multiple?: boolean }) {
  const actif = (c: string) => (Array.isArray(valeur) ? valeur.includes(c) : valeur === c);
  return (
    <div className="champ">
      <p className="champ-libelle">{libelle}</p>
      <div className="pastilles" role={multiple ? 'group' : 'radiogroup'} aria-label={libelle}>
        {options.map(([c, l]) => <button key={c} type="button" role={multiple ? 'checkbox' : 'radio'} aria-checked={actif(c)} className={`pastille-choix ${actif(c) ? 'actif' : ''}`} onClick={() => choisir(c)}>{l}</button>)}
      </div>
    </div>
  );
}

export function EtiquetteAppel({ a }: { a: Pick<Appel, 'priorite' | 'statut'> }) {
  return <span className="etiquettes"><span className={`prio ${a.priorite}`}>{PRIORITES[a.priorite]}</span><span className={`statut a-${a.statut}`}>{STATUTS_APPEL[a.statut]}</span></span>;
}
export function Chrono({ a }: { a: Appel }) {
  const c = chrono(a, useHorloge());
  return c && <span className={`chrono ${c.ton}`}>{c.texte}</span>;
}
export const Vide = ({ children }: { children: ReactNode }) => <p className="vide">{children}</p>;

/** Recherche d'une référence du catalogue, par PN ou désignation. */
export function ChoixArticle({ libelle, valeur, choisir, priorites = [] }: { libelle: string; valeur?: string; choisir: (a: Article | null) => void; priorites?: string[] }) {
  const [q, setQ] = useState('');
  const choisi = useLiveQuery(async () => (valeur ? await db.articles.get(valeur) : undefined), [valeur]);
  const cle = priorites.join('|');
  const props = useLiveQuery(async () => {
    const mots = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!mots.length) return (await db.articles.bulkGet(cle ? cle.split('|') : [])).filter((a) => !!a).slice(0, 8);
    return db.articles.filter((a) => mots.every((m) => `${a.pn} ${a.designation ?? ''}`.toLowerCase().includes(m))).limit(8).toArray();
  }, [q, cle]) ?? [];
  if (valeur) return (
    <div className="champ"><p className="champ-libelle">{libelle}</p>
      <p className="piece-choisie"><span><strong>{choisi?.designation ?? valeur}</strong><small>{valeur}</small></span><button type="button" className="petit" onClick={() => choisir(null)}>Changer</button></p></div>
  );
  return (
    <div className="champ">
      <label className="champ-libelle">{libelle}<input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Nom ou référence" /></label>
      <ul className="propositions">
        {props.map((a) => <li key={a!.pn}><button type="button" onClick={() => choisir(a!)}>{a!.designation ?? a!.pn}<small>{a!.pn}</small></button></li>)}
        {q.trim().length > 2 && !props.length && <li><button type="button" onClick={() => choisir({ pn: q.trim().toUpperCase(), designation: null })}>Utiliser « {q.trim().toUpperCase()} »<small>Absent du catalogue, sera à régulariser</small></button></li>}
      </ul>
    </div>
  );
}
