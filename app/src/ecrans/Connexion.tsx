import { useState, type FormEvent } from 'react';
import { supabase } from '../supabase';
import { LogoGbm } from '../composants/Logos';
import { deconnecter } from '../local/session';
import { avecDelaiMax, messageConnexion } from '../local/connexion';

const REFUS = 'refus-connexion';

export function Connexion() {
  const [email, setEmail] = useState('');
  const [mdp, setMdp] = useState('');
  const [erreur, setErreur] = useState(() => sessionStorage.getItem(REFUS) ?? '');
  const [encours, setEncours] = useState(false);

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    setEncours(true); setErreur(''); sessionStorage.removeItem(REFUS);
    try {
      const { data, error } = await avecDelaiMax(supabase.auth.signInWithPassword({ email: email.trim(), password: mdp }));
      if (error) setErreur(messageConnexion(error, navigator.onLine));
      else if (data.user) { // la base refuse déjà tout à un compte désactivé ; ici, on le dit au lieu d'ouvrir des écrans vides
        const p = await supabase.from('profils').select('actif').eq('id', data.user.id).maybeSingle();
        if (p.data?.actif === false) { sessionStorage.setItem(REFUS, 'Ce compte est désactivé. Adressez-vous à un administrateur.'); await deconnecter(); }
      }
    } catch (e) {
      setErreur(messageConnexion(e as { status?: number }, navigator.onLine));
    } finally { setEncours(false); }
  }

  return (
    <form className="page connexion" onSubmit={envoyer}>
      <LogoGbm complet hauteur={72} />
      <h1>Connexion</h1>
      <label>Adresse e-mail<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
      <label>Mot de passe<input type="password" autoComplete="current-password" value={mdp} onChange={(e) => setMdp(e.target.value)} required /></label>
      {erreur && <p className="erreur">{erreur}</p>}
      <button className="principal" disabled={encours}>{encours ? 'Connexion…' : 'Se connecter'}</button>
    </form>
  );
}
