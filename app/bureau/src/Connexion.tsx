import { useState, type FormEvent } from 'react';
import { supabase } from '../../src/supabase';
import { avecDelaiMax, messageConnexion } from '../../src/local/connexion';

export function Connexion({ message = '' }: { message?: string }) {
  const [email, setEmail] = useState('');
  const [mdp, setMdp] = useState('');
  const [erreur, setErreur] = useState('');
  const [encours, setEncours] = useState(false);

  async function envoyer(e: FormEvent) {
    e.preventDefault();
    setEncours(true); setErreur('');
    try {
      const { error } = await avecDelaiMax(supabase.auth.signInWithPassword({ email: email.trim(), password: mdp }));
      if (error) setErreur(messageConnexion(error, navigator.onLine));
    } catch (err) {
      setErreur(messageConnexion(err as { status?: number }, navigator.onLine));
    } finally { setEncours(false); }
  }

  return (
    <form className="bureau-connexion" onSubmit={envoyer}>
      <h1>Connexion au Bureau</h1>
      {message && <p className="erreur" role="alert">{message}</p>}
      <label>Adresse e-mail<input type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required /></label>
      <label>Mot de passe<input type="password" autoComplete="current-password" value={mdp} onChange={(e) => setMdp(e.target.value)} required /></label>
      {erreur && <p className="erreur">{erreur}</p>}
      <button className="principal" disabled={encours}>{encours ? 'Connexion…' : 'Se connecter'}</button>
    </form>
  );
}
