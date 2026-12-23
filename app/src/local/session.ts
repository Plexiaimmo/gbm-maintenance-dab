import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '../supabase';
import { oublierNavigation } from './navigation';

const CLE = 'utilisateur';
export type Utilisateur = { id: string };

export const memoriserUtilisateur = (id: string) => localStorage.setItem(CLE, id);
export const oublierUtilisateur = () => { localStorage.removeItem(CLE); localStorage.removeItem('role'); localStorage.removeItem('roles'); localStorage.removeItem('technicien:ecran'); localStorage.removeItem('nom'); oublierNavigation(); };

/** L'utilisateur de la tablette : celui de la session, ou le dernier connecté si la session n'a pas pu être
 *  rafraîchie (hors ligne). Seule une déconnexion volontaire l'oublie. */
export function utilisateurCourant(session: Session | null): Utilisateur | null {
  if (session?.user) { memoriserUtilisateur(session.user.id); return { id: session.user.id }; }
  return utilisateurMemorise();
}

/** Le dernier utilisateur connecté sur la tablette, lu sur place : sa mémorisation, ou à défaut la session
 *  gardée par Supabase (tablette connectée avant que la mémorisation existe). Aucun appel réseau. */
export function utilisateurMemorise(): Utilisateur | null {
  const id = localStorage.getItem(CLE);
  if (id) return { id };
  for (let i = 0; i < localStorage.length; i++) {
    const cle = localStorage.key(i);
    if (!cle || !/^sb-.+-auth-token$/.test(cle)) continue;
    try {
      const u = (JSON.parse(localStorage.getItem(cle) ?? '') as { user?: { id?: unknown } }).user?.id;
      if (typeof u === 'string' && u) { memoriserUtilisateur(u); return { id: u }; }
    } catch { /* contenu illisible : ignoré */ }
  }
  return null;
}

/** Attente maximale du serveur au démarrage : passé ce délai, l'application s'ouvre avec ce que la tablette sait. */
export const DELAI_DEMARRAGE_MS = 3_000;

export function useSession(): { session: Session | null; utilisateur: Utilisateur | null; pret: boolean } {
  const [session, setSession] = useState<Session | null>(null);
  // Un utilisateur déjà connecté sur cette tablette n'attend pas le serveur (hors ligne, le rafraîchissement peut durer).
  const [pret, setPret] = useState(() => !!utilisateurMemorise());
  useEffect(() => {
    const filet = setTimeout(() => setPret(true), DELAI_DEMARRAGE_MS);
    supabase.auth.getSession().then(({ data }) => { setSession(data.session); setPret(true); }).catch(() => setPret(true)).finally(() => clearTimeout(filet));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => { clearTimeout(filet); data.subscription.unsubscribe(); };
  }, []);
  return { session, utilisateur: utilisateurCourant(session), pret };
}

/** La confirmation se fait dans l'application (bouton « Oui, me déconnecter ») :
 *  window.confirm est bloqué dans certains navigateurs et répond « non » sans rien afficher. */
export async function deconnecter(recharger: () => void = () => window.location.reload()) {
  oublierUtilisateur();
  await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
  oublierUtilisateur(); // l'écran a pu se redessiner entre-temps et le mémoriser à nouveau
  recharger();
}
