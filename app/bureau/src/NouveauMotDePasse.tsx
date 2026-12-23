import { useRef, useState, type FormEvent } from 'react';
import { supabase } from '../../src/supabase';
import { avecDelaiMax, messageConnexion } from '../../src/local/connexion';
import { messageMotDePasse, MSG_MDP_CONFIRMATION } from './motDePasse';

export function NouveauMotDePasse({ termine, deconnecter }: { termine: () => void; deconnecter: () => void }) {
  const [mdp, setMdp] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [erreur, setErreur] = useState('');
  const [encours, setEncours] = useState(false);
  // Mot de passe déjà accepté par Supabase : un réessai (après un échec de mdp_change) ne le renvoie pas (sinon same_password).
  const enregistre = useRef<string | null>(null);

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    if (mdp.length < 10) { setErreur('Le mot de passe doit contenir au moins 10 caractères.'); return; }
    if (mdp !== confirmation) { setErreur('Les deux saisies ne sont pas identiques.'); return; }
    setEncours(true); setErreur('');
    try {
      if (enregistre.current !== mdp) {
        const { error } = await avecDelaiMax(supabase.auth.updateUser({ password: mdp }));
        if (error) { setErreur(messageMotDePasse(error)); return; }
        enregistre.current = mdp;
      }
      const { error: e2 } = await avecDelaiMax(Promise.resolve(supabase.rpc('mdp_change')));
      if (e2) { setErreur(MSG_MDP_CONFIRMATION); return; }
      termine();
    } catch (err) {
      setErreur(messageConnexion(err as { status?: number }, navigator.onLine));
    } finally { setEncours(false); }
  }

  return (
    <form className="bureau-connexion page connexion" onSubmit={envoyer}>
      <h1>Choisissez votre mot de passe</h1>
      <p>Votre mot de passe actuel est provisoire. Choisissez-en un nouveau (10 caractères minimum).</p>
      <label>Nouveau mot de passe<input type="password" autoComplete="new-password" value={mdp} onChange={(e) => setMdp(e.target.value)} required /></label>
      <label>Confirmez le mot de passe<input type="password" autoComplete="new-password" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} required /></label>
      {erreur && <p className="erreur" role="alert">{erreur}</p>}
      <button className="principal" disabled={encours}>{encours ? 'Enregistrement…' : 'Enregistrer'}</button>
      <button type="button" className="secondaire" onClick={deconnecter}>Se déconnecter</button>
    </form>
  );
}
