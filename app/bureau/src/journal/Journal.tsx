import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../../src/supabase';
import { cibleLigne, decrireLigne } from './lignes';

type Ligne = { id: number; at: string; par: string | null; objet: string; cle: string | null; action: string; avant: Record<string, unknown> | null; apres: Record<string, unknown> | null };
type Personne = { id: string; nom: string };

const PAGE = 100;
const OBJETS = ['profils', 'banques', 'sites', 'dab', 'articles', 'checklist_items', 'parametres', 'utilisateur'];
const MSG_ERREUR = 'Impossible de lire le journal. Vérifiez la connexion et réessayez.';
const p2 = (n: number) => String(n).padStart(2, '0');
const dateHeure = (s: string) => { const d = new Date(s); return `${p2(d.getDate())}/${p2(d.getMonth() + 1)} ${p2(d.getHours())}:${p2(d.getMinutes())}`; };

export function Journal() {
  const [lignes, setLignes] = useState<Ligne[]>([]);
  const [personnes, setPersonnes] = useState<Personne[]>([]);
  const [objet, setObjet] = useState('');
  const [par, setPar] = useState('');
  const [encours, setEncours] = useState(true);
  const [fini, setFini] = useState(false);
  const [erreur, setErreur] = useState('');

  useEffect(() => {
    void Promise.resolve(supabase.from('profils').select('id, nom')).then(({ data }) => setPersonnes((data as Personne[] | null) ?? []), () => {});
  }, []);

  // Numéro de la dernière demande : une réponse plus ancienne (autre filtre, « Voir plus » périmé) est ignorée.
  const numero = useRef(0);
  const charger = useCallback(async (apresId: number | null, remplacer: boolean) => {
    const mien = ++numero.current;
    setEncours(true); setErreur('');
    if (remplacer) { setLignes([]); setFini(false); }
    try {
      let q = supabase.from('journal').select('id, at, par, objet, cle, action, avant, apres').order('id', { ascending: false }).limit(PAGE);
      if (objet) q = q.eq('objet', objet);
      if (par === 'systeme') q = q.is('par', null); else if (par) q = q.eq('par', par);
      if (apresId !== null) q = q.lt('id', apresId);
      const { data, error } = await q;
      if (mien !== numero.current) return;
      if (error) throw error;
      const recues = (data as Ligne[] | null) ?? [];
      setLignes((l) => (remplacer ? recues : [...l, ...recues]));
      setFini(recues.length < PAGE);
    } catch {
      if (mien !== numero.current) return;
      if (remplacer) setLignes([]);
      setErreur(MSG_ERREUR);
    } finally { if (mien === numero.current) setEncours(false); }
  }, [objet, par]);

  useEffect(() => { void charger(null, true); }, [charger]);

  const noms = useMemo(() => new Map(personnes.map((x) => [x.id, x.nom])), [personnes]);
  const nom = (id: string | null) => (id === null ? 'Système' : (personnes.find((x) => x.id === id)?.nom ?? 'Personne inconnue'));

  return (
    <section className="journal">
      <h2>Journal des actions</h2>
      <div className="ligne">
        <label>Objet{' '}
          <select value={objet} onChange={(e) => setObjet(e.target.value)}>
            <option value="">Tous</option>
            {OBJETS.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        </label>
        <label>Personne{' '}
          <select value={par} onChange={(e) => setPar(e.target.value)}>
            <option value="">Toutes</option>
            <option value="systeme">Système</option>
            {personnes.map((x) => <option key={x.id} value={x.id}>{x.nom}</option>)}
          </select>
        </label>
      </div>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <table className="tableau">
        <thead><tr><th>Date</th><th>Qui</th><th>Objet</th><th>Concerne</th><th>Changement</th></tr></thead>
        <tbody>
          {lignes.map((l) => (
            <tr key={l.id}>
              <td>{dateHeure(l.at)}</td><td>{nom(l.par)}</td><td>{l.objet}</td><td>{cibleLigne({ ...l, cle: l.cle ?? '' }, noms)}</td><td>{decrireLigne(l)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {!encours && !erreur && lignes.length === 0 && <p>Aucune action enregistrée.</p>}
      {encours && <p>Chargement…</p>}
      {!encours && !fini && lignes.length > 0 && (
        <button className="secondaire" onClick={() => void charger(lignes[lignes.length - 1].id, false)}>Voir plus</button>
      )}
    </section>
  );
}
