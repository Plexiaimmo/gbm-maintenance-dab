import { beforeEach, expect, test } from 'vitest';
import { utilisateurCourant, memoriserUtilisateur, oublierUtilisateur } from './session';

beforeEach(() => localStorage.clear());

test('session valide : son utilisateur, mémorisé', () => {
  expect(utilisateurCourant({ user: { id: 'u1' } } as never)).toEqual({ id: 'u1' });
  expect(utilisateurCourant(null)).toEqual({ id: 'u1' });
});

test('session expirée hors ligne : on garde l\'utilisateur mémorisé, la tablette reste utilisable', () => {
  memoriserUtilisateur('u2');
  expect(utilisateurCourant(null)).toEqual({ id: 'u2' });
});

test('déconnexion volontaire : plus d\'utilisateur', () => {
  memoriserUtilisateur('u3'); oublierUtilisateur();
  expect(utilisateurCourant(null)).toBeNull();
});

test('déconnexion : ne dépend pas de window.confirm (bloqué dans certains navigateurs, il répond « non » sans rien afficher)', async () => {
  const { deconnecter } = await import('./session');
  const avant = window.confirm;
  window.confirm = () => false;
  memoriserUtilisateur('u4');
  let recharge = false;
  await deconnecter(() => { recharge = true; });
  window.confirm = avant;
  expect(utilisateurCourant(null)).toBeNull();
  expect(recharge).toBe(true);
});

test("déconnexion : l'écran mémorisé est oublié, le suivant ne tombe pas sur la fiche d'un autre", async () => {
  const { memoriserEcran, memoriserPartie, lireEcran, lirePartie } = await import('./navigation');
  memoriserEcran({ nom: 'fiche', ficheId: 'F9' }); memoriserPartie('F9', 3);
  oublierUtilisateur();
  expect(lireEcran()).toEqual({ nom: 'liste' });
  expect(lirePartie('F9')).toBe(1);
});

test('tablette déjà connectée avant la mémorisation : l\'utilisateur est lu dans la session gardée, sans attendre le serveur', async () => {
  const { utilisateurMemorise } = await import('./session');
  localStorage.setItem('sb-abc-auth-token', JSON.stringify({ access_token: 'x', user: { id: 'u5' } }));
  expect(utilisateurMemorise()).toEqual({ id: 'u5' });
  expect(utilisateurCourant(null)).toEqual({ id: 'u5' });
});

test('aucune trace de connexion : pas d\'utilisateur', async () => {
  const { utilisateurMemorise } = await import('./session');
  localStorage.setItem('sb-abc-auth-token', 'pas du json');
  expect(utilisateurMemorise()).toBeNull();
});

test("déconnexion : un écran redessiné pendant la déconnexion ne remémorise pas l'ancien utilisateur", async () => {
  const { deconnecter } = await import('./session'); const { supabase } = await import('../supabase');
  const vrai = supabase.auth.signOut; supabase.auth.signOut = (async () => { memoriserUtilisateur('u5'); return { error: null }; }) as typeof vrai;
  await deconnecter(() => undefined); supabase.auth.signOut = vrai;
  expect(utilisateurCourant(null)).toBeNull();
});

test("déconnexion : cet appareil seulement, jamais les autres sessions du compte (une tablette qui a encore des saisies à envoyer)", async () => {
  const { deconnecter } = await import('./session'); const { supabase } = await import('../supabase'); const vrai = supabase.auth.signOut; let portee: unknown;
  supabase.auth.signOut = (async (o?: { scope?: string }) => { portee = o?.scope; return { error: null }; }) as typeof vrai;
  await deconnecter(() => undefined); supabase.auth.signOut = vrai; expect(portee).toBe('local');
});
