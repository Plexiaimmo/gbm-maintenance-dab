// Gestion des comptes : lister, créer, rôles, désactiver, réactiver, mot de passe, tablette perdue, supprimer.
// Réservé à un admin, selon la même règle que la base : a_role('admin') évalué avec le jeton de l'appelant
// (compte actif, session non coupée : une session ouverte avant revoque_le est refusée, même rafraîchie).
// La logique est dans traitement.ts ; ce fichier ne fait que relier ses services à Supabase.
import { createClient, type User } from 'npm:@supabase/supabase-js@2';
import { erreurSupabase, traiter, type Compte, type Services } from './traitement.ts';

const URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON = Deno.env.get('SUPABASE_ANON_KEY')!;
const entetes = {
  'Content-Type': 'application/json',
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};
const rep = (statut: number, corps: unknown) => new Response(JSON.stringify(corps), { status: statut, headers: entetes });
const sansSession = { persistSession: false, autoRefreshToken: false };

/** Erreur Supabase ⇒ exception : refus d'Auth 4xx ⇒ réponse 400 en français, le reste ⇒ 500 (voir erreurSupabase). */
const echec = (quoi: string, e: { message: string; status?: number; code?: string } | null) => {
  if (e) throw erreurSupabase(quoi, e);
};
const versCompte = (u: User): Compte => ({
  id: u.id,
  email: u.email ?? null,
  derniere_connexion: u.last_sign_in_at ?? null,
  banni: !!u.banned_until && Date.parse(u.banned_until) > Date.now(),
});

function services(): Services {
  // Client service_role : jamais exposé ; il ne sert qu'après la vérification de l'appelant.
  const admin = createClient(URL, SERVICE, { auth: sansSession });
  return {
    async adminAppelant(jwt) {
      const { data: u } = await admin.auth.getUser(jwt);
      if (!u.user) return null;
      const appelant = createClient(URL, ANON, { auth: sansSession, global: { headers: { Authorization: `Bearer ${jwt}` } } });
      const { data, error } = await appelant.rpc('a_role', { r: 'admin' });
      return !error && data === true ? u.user.id : null;
    },
    async profils() {
      const { data, error } = await admin.from('profils').select('id, nom, roles, actif, desactive_le, revoque_le');
      echec('lecture des profils', error);
      return data ?? [];
    },
    async comptes() {
      const { data, error } = await admin.auth.admin.listUsers({ perPage: 1000 });
      echec('liste des comptes', error);
      return data.users.map(versCompte);
    },
    async compte(id) {
      const { data, error } = await admin.auth.admin.getUserById(id);
      if (error?.status === 404) return null;
      echec('lecture du compte', error);
      return data.user ? versCompte(data.user) : null;
    },
    async creerCompte(email, motDePasse) {
      const { data, error } = await admin.auth.admin.createUser({ email, password: motDePasse, email_confirm: true });
      if (error && (error.code === 'email_exists' || /already/i.test(error.message))) return 'existe';
      echec('création du compte', error);
      return { id: data.user!.id };
    },
    async supprimerCompte(id) {
      const { error } = await admin.auth.admin.deleteUser(id);
      echec('suppression du compte', error);
    },
    async creerProfil(p) {
      const { error } = await admin.from('profils').insert(p);
      echec('création du profil', error);
    },
    async majProfil(id, champs) {
      const { error } = await admin.from('profils').update(champs).eq('id', id);
      echec('mise à jour du profil', error);
    },
    async definirMotDePasse(id, motDePasse) {
      const { error } = await admin.auth.admin.updateUserById(id, { password: motDePasse });
      echec('changement du mot de passe', error);
    },
    async bannir(id) {
      const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: '876000h' });
      echec('interdiction de connexion', error);
    },
    async debannir(id) {
      const { error } = await admin.auth.admin.updateUserById(id, { ban_duration: 'none' });
      echec('levée de l\'interdiction de connexion', error);
    },
    async aSaisiDesDonnees(id) {
      const { data, error } = await admin.rpc('a_saisi_des_donnees', { p_id: id });
      echec('recherche des données saisies', error);
      return data === true;
    },
    async journaliser(par, cle, apres) {
      const { error } = await admin.from('journal').insert({ objet: 'utilisateur', cle, action: 'admin', par, apres });
      echec('journal', error);
    },
  };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: entetes });
  if (req.method !== 'POST') return rep(405, { erreur: 'Méthode non autorisée' });
  const jwt = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const corps = await req.json().catch(() => ({}));
  const r = await traiter(jwt, corps, services());
  return rep(r.statut, r.corps);
});
