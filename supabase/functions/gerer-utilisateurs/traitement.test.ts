import { test } from 'node:test';
import assert from 'node:assert/strict';
import { erreurSupabase, RefusSupabase, traiter, type Compte, type Profil, type Services } from './traitement.ts';
import { CUMUL_CONSULTANT } from './regles.ts';

const MDP = 'Secret-Provisoire-42';
// a = l'admin appelant, b = un autre admin, t = technicien, c = consultant désactivé et banni
const PROFILS: Profil[] = [
  { id: 'b', nom: 'Bruno', roles: ['admin', 'superviseur'], actif: true, desactive_le: null, revoque_le: null },
  { id: 'a', nom: 'Admin', roles: ['admin'], actif: true, desactive_le: null, revoque_le: null },
  { id: 't', nom: 'Tech', roles: ['technicien'], actif: true, desactive_le: null, revoque_le: null },
  { id: 'c', nom: 'Chaker', roles: ['consultant'], actif: false, desactive_le: '2026-12-01T10:00:00Z', revoque_le: '2026-12-01T10:00:00Z' },
];
const COMPTES: Compte[] = [
  { id: 'a', email: 'a@test.local', derniere_connexion: '2026-12-10T08:00:00Z', banni: false },
  { id: 'b', email: 'b@test.local', derniere_connexion: null, banni: false },
  { id: 't', email: 't@test.local', derniere_connexion: '2026-12-09T08:00:00Z', banni: false },
  { id: 'c', email: 'c@test.local', derniere_connexion: '2026-11-30T08:00:00Z', banni: true },
];

type Appel = [string, ...unknown[]];
function faux(o: { profils?: Profil[]; existe?: boolean; saisi?: string[]; saisiEchoue?: string[]; profilEchoue?: boolean; panne?: string } = {}) {
  const appels: Appel[] = [];
  const note = (...a: Appel) => { appels.push(a); };
  const profils = o.profils ?? PROFILS;
  const s: Services = {
    adminAppelant: async (jwt) => { note('adminAppelant', jwt); return jwt === 'jeton-admin' ? 'a' : null; },
    profils: async () => { if (o.panne) throw new Error(o.panne); return profils.map((p) => ({ ...p })); },
    comptes: async () => COMPTES,
    compte: async (id) => COMPTES.find((c) => c.id === id) ?? null,
    creerCompte: async (email, mdp) => { note('creerCompte', email, mdp); return o.existe ? 'existe' : { id: 'nouveau' }; },
    supprimerCompte: async (id) => { note('supprimerCompte', id); },
    creerProfil: async (p) => { note('creerProfil', p); if (o.profilEchoue) throw new Error('insertion refusée'); },
    majProfil: async (id, champs) => { note('majProfil', id, champs); },
    definirMotDePasse: async (id, mdp) => { note('definirMotDePasse', id, mdp); },
    bannir: async (id) => { note('bannir', id); },
    debannir: async (id) => { note('debannir', id); },
    aSaisiDesDonnees: async (id) => { if ((o.saisiEchoue ?? []).includes(id)) throw new Error('rpc'); return (o.saisi ?? []).includes(id); },
    journaliser: async (par, cle, apres) => { note('journaliser', par, cle, apres); },
  };
  return { s, appels, noms: () => appels.map((a) => a[0]) };
}
const appeler = (f: ReturnType<typeof faux>, corps: unknown) => traiter('jeton-admin', corps, f.s);

test('sans jeton, ou jeton d\'un non-admin : 403 et rien d\'autre', async () => {
  const f = faux();
  assert.deepEqual(await traiter('', { action: 'lister' }, f.s), { statut: 403, corps: { erreur: 'Non autorisé' } });
  assert.deepEqual(await traiter('jeton-superviseur', { action: 'desactiver', id: 't' }, f.s), { statut: 403, corps: { erreur: 'Non autorisé' } });
  assert.deepEqual(f.noms(), ['adminAppelant']);
});

test('lister : profils fusionnés avec les comptes, triés par nom, sans journal', async () => {
  const f = faux({ saisi: ['t'] });
  const r = await appeler(f, { action: 'lister' });
  assert.equal(r.statut, 200);
  assert.deepEqual(r.corps, { utilisateurs: [
    { id: 'a', nom: 'Admin', email: 'a@test.local', roles: ['admin'], actif: true, desactive_le: null, revoque_le: null, derniere_connexion: '2026-12-10T08:00:00Z', a_des_donnees: false },
    { id: 'b', nom: 'Bruno', email: 'b@test.local', roles: ['admin', 'superviseur'], actif: true, desactive_le: null, revoque_le: null, derniere_connexion: null, a_des_donnees: false },
    { id: 'c', nom: 'Chaker', email: 'c@test.local', roles: ['consultant'], actif: false, desactive_le: '2026-12-01T10:00:00Z', revoque_le: '2026-12-01T10:00:00Z', derniere_connexion: '2026-11-30T08:00:00Z', a_des_donnees: false },
    { id: 't', nom: 'Tech', email: 't@test.local', roles: ['technicien'], actif: true, desactive_le: null, revoque_le: null, derniere_connexion: '2026-12-09T08:00:00Z', a_des_donnees: true },
  ] });
  assert.ok(!f.noms().includes('journaliser'));
});

test('lister : si aSaisiDesDonnees échoue pour une personne, la liste revient avec a_des_donnees: true pour elle', async () => {
  const f = faux({ saisiEchoue: ['b'], saisi: [] });
  const r = await appeler(f, { action: 'lister' });
  assert.equal(r.statut, 200);
  const u = (r.corps as { utilisateurs: { id: string; a_des_donnees: boolean }[] }).utilisateurs;
  assert.deepEqual(u.map((x) => [x.id, x.a_des_donnees]), [['a', false], ['b', true], ['c', false], ['t', false]]);
});

test('creer : ancien corps (role, sans action) accepté, mot de passe provisoire, journal sans mot de passe', async () => {
  const f = faux();
  const r = await appeler(f, { nom: ' Chaker ', email: 'Chaker@Exemple.com', role: 'consultant', mot_de_passe: MDP });
  assert.deepEqual(r, { statut: 200, corps: { id: 'nouveau' } });
  assert.deepEqual(f.appels.slice(1), [
    ['creerCompte', 'chaker@exemple.com', MDP],
    ['creerProfil', { id: 'nouveau', nom: 'Chaker', roles: ['consultant'], mdp_provisoire: true }],
    ['journaliser', 'a', 'nouveau', { action: 'creer', nom: 'Chaker', email: 'chaker@exemple.com', roles: ['consultant'] }],
  ]);
});

test('creer : rôles multiples (doublons retirés)', async () => {
  const f = faux();
  const r = await appeler(f, { action: 'creer', nom: 'T', email: 't2@test.local', roles: ['technicien', 'magasinier', 'technicien'], mot_de_passe: MDP });
  assert.equal(r.statut, 200);
  assert.deepEqual((f.appels.find((a) => a[0] === 'creerProfil')![1] as Profil).roles, ['technicien', 'magasinier']);
});

test('creer : corps invalide refusé (400) sans rien créer', async () => {
  const f = faux();
  const base = { action: 'creer', nom: 'T', email: 't2@test.local', mot_de_passe: MDP };
  assert.deepEqual(await appeler(f, { ...base, roles: ['chef'] }), { statut: 400, corps: { erreur: 'Rôle inconnu : chef.' } });
  assert.deepEqual(await appeler(f, { ...base, roles: [] }), { statut: 400, corps: { erreur: 'Choisissez au moins un rôle.' } });
  assert.deepEqual(await appeler(f, { ...base, roles: ['lecture'], mot_de_passe: 'court' }),
    { statut: 400, corps: { erreur: 'Le mot de passe doit faire au moins 10 caractères.' } });
  assert.deepEqual(f.noms().filter((n) => n !== 'adminAppelant'), []);
});

test('creer : adresse déjà prise (409) ; profil refusé ⇒ compte retiré (500)', async () => {
  const corps = { action: 'creer', nom: 'T', email: 't2@test.local', roles: ['lecture'], mot_de_passe: MDP };
  const f1 = faux({ existe: true });
  assert.deepEqual(await appeler(f1, corps), { statut: 409, corps: { erreur: 'Cette adresse e-mail est déjà utilisée.' } });
  assert.ok(!f1.noms().includes('creerProfil'));
  const f2 = faux({ profilEchoue: true });
  const r = await appeler(f2, corps);
  assert.equal(r.statut, 500);
  assert.ok(f2.appels.some((a) => a[0] === 'supprimerCompte' && a[1] === 'nouveau'));
  assert.ok(!f2.noms().includes('journaliser'));
});

test('roles : un admin ne peut pas se retirer admin ; un autre admin, si', async () => {
  const f = faux();
  assert.deepEqual(await appeler(f, { action: 'roles', id: 'a', roles: ['superviseur'] }),
    { statut: 400, corps: { erreur: 'Vous ne pouvez pas vous retirer le rôle admin.' } });
  assert.ok(!f.noms().includes('majProfil'));
  assert.deepEqual(await appeler(f, { action: 'roles', id: 'b', roles: ['superviseur', 'superviseur'] }), { statut: 200, corps: { ok: true } });
  assert.deepEqual(f.appels.filter((a) => a[0] !== 'adminAppelant'), [
    ['majProfil', 'b', { roles: ['superviseur'] }],
    ['journaliser', 'a', 'b', { action: 'roles', roles: ['superviseur'] }],
  ]);
});

test('consultant + admin ou superviseur refusé (400) à la création et au changement de rôles, sans rien écrire', async () => {
  const f = faux();
  assert.deepEqual(await appeler(f, { action: 'creer', email: 'x@test.local', nom: 'X', roles: ['consultant', 'admin'], mot_de_passe: MDP }),
    { statut: 400, corps: { erreur: CUMUL_CONSULTANT } });
  assert.deepEqual(await appeler(f, { action: 'roles', id: 'c', roles: ['consultant', 'superviseur'] }),
    { statut: 400, corps: { erreur: CUMUL_CONSULTANT } });
  assert.deepEqual(f.noms().filter((n) => n !== 'adminAppelant'), []);
});

test('identifiant manquant (400) ou inconnu (404)', async () => {
  const f = faux();
  assert.deepEqual(await appeler(f, { action: 'desactiver' }), { statut: 400, corps: { erreur: 'Identifiant manquant.' } });
  for (const action of ['roles', 'desactiver', 'reactiver', 'mot_de_passe', 'tablette_perdue', 'supprimer']) {
    const r = await appeler(f, { action, id: 'inconnu', roles: ['lecture'], mot_de_passe: MDP });
    assert.deepEqual(r, { statut: 404, corps: { erreur: 'Utilisateur introuvable.' } }, action);
  }
  assert.deepEqual(f.noms().filter((n) => n !== 'adminAppelant'), []);
});

test('desactiver : soi-même refusé ; un autre désactivé et journalisé', async () => {
  const f = faux();
  assert.deepEqual(await appeler(f, { action: 'desactiver', id: 'a' }),
    { statut: 400, corps: { erreur: 'Vous ne pouvez pas désactiver votre propre compte.' } });
  assert.deepEqual(await appeler(f, { action: 'desactiver', id: 't' }), { statut: 200, corps: { ok: true } });
  assert.deepEqual(f.appels.filter((a) => a[0] !== 'adminAppelant'), [
    ['majProfil', 't', { actif: false }],
    ['journaliser', 'a', 't', { action: 'desactiver' }],
  ]);
});

test('dernier admin actif protégé sur tous les gestes qui retirent le pouvoir admin', async () => {
  // État où b est le seul admin actif (a vient de perdre admin, par exemple dans un autre onglet)
  const profils = PROFILS.map((p) => (p.id === 'a' ? { ...p, roles: ['superviseur'] } : p));
  for (const corps of [
    { action: 'roles', id: 'b', roles: ['superviseur'] },
    { action: 'desactiver', id: 'b' },
    { action: 'tablette_perdue', id: 'b' },
    { action: 'supprimer', id: 'b' },
  ]) {
    const f = faux({ profils });
    assert.deepEqual(await appeler(f, corps), { statut: 400, corps: { erreur: 'Il doit rester au moins un admin actif.' } }, corps.action);
    assert.deepEqual(f.noms(), ['adminAppelant'], corps.action);
  }
});

test('reactiver : lève l\'interdiction de connexion si le compte était banni, sans effacer revoque_le', async () => {
  const f = faux();
  assert.deepEqual(await appeler(f, { action: 'reactiver', id: 'c' }), { statut: 200, corps: { ok: true } });
  assert.deepEqual(f.appels.filter((a) => a[0] !== 'adminAppelant'), [
    ['majProfil', 'c', { actif: true }],
    ['debannir', 'c'],
    ['journaliser', 'a', 'c', { action: 'reactiver' }],
  ]);
  const g = faux();
  await appeler(g, { action: 'reactiver', id: 't' });
  assert.ok(!g.noms().includes('debannir'));
});

test('mot_de_passe : 10 caractères ; redevient provisoire ; jamais dans le journal', async () => {
  const f = faux();
  assert.deepEqual(await appeler(f, { action: 'mot_de_passe', id: 't', mot_de_passe: 'court' }),
    { statut: 400, corps: { erreur: 'Le mot de passe doit faire au moins 10 caractères.' } });
  assert.deepEqual(await appeler(f, { action: 'mot_de_passe', id: 't', mot_de_passe: MDP }), { statut: 200, corps: { ok: true } });
  assert.deepEqual(f.appels.filter((a) => a[0] !== 'adminAppelant'), [
    ['definirMotDePasse', 't', MDP],
    ['majProfil', 't', { mdp_provisoire: true }],
    ['journaliser', 'a', 't', { action: 'mot_de_passe' }],
  ]);
});

test('tablette_perdue : bannir d\'abord, puis dater la coupure ; pas sur son propre compte', async () => {
  const f = faux();
  assert.deepEqual(await appeler(f, { action: 'tablette_perdue', id: 'a' }),
    { statut: 400, corps: { erreur: 'Vous ne pouvez pas couper vos propres sessions : demandez-le à un autre admin.' } });
  const avant = Date.now();
  assert.deepEqual(await appeler(f, { action: 'tablette_perdue', id: 't' }), { statut: 200, corps: { ok: true } });
  const suite = f.appels.filter((a) => a[0] !== 'adminAppelant');
  assert.deepEqual(suite.map((a) => a[0]), ['bannir', 'majProfil', 'journaliser']);
  assert.equal(suite[0][1], 't');
  const { revoque_le } = suite[1][2] as { revoque_le: string };
  assert.deepEqual(suite[1][2], { actif: false, revoque_le });
  assert.ok(Date.parse(revoque_le) >= avant - 1000 && Date.parse(revoque_le) <= Date.now() + 1000, revoque_le);
  assert.deepEqual(suite[2], ['journaliser', 'a', 't', { action: 'tablette_perdue', revoque_le }]);
});

test('supprimer : refusé si la personne a saisi des données ou si c\'est soi ; sinon compte supprimé', async () => {
  const f = faux({ saisi: ['c'] });
  assert.deepEqual(await appeler(f, { action: 'supprimer', id: 'c' }),
    { statut: 400, corps: { erreur: 'Cette personne a déjà saisi des données : désactivez-la.' } });
  assert.deepEqual(await appeler(f, { action: 'supprimer', id: 'a' }),
    { statut: 400, corps: { erreur: 'Vous ne pouvez pas supprimer votre propre compte.' } });
  assert.ok(!f.noms().includes('supprimerCompte'));
  assert.deepEqual(await appeler(f, { action: 'supprimer', id: 't' }), { statut: 200, corps: { ok: true } });
  assert.deepEqual(f.appels.filter((a) => ['supprimerCompte', 'journaliser'].includes(a[0])), [
    ['supprimerCompte', 't'],
    ['journaliser', 'a', 't', { action: 'supprimer', nom: 'Tech' }],
  ]);
});

test('action inconnue : 400', async () => {
  assert.deepEqual(await appeler(faux(), { action: 'promouvoir', id: 't' }), { statut: 400, corps: { erreur: 'Action inconnue : promouvoir.' } });
});

test('panne d\'un service : 500, message générique, mot de passe jamais écrit dans les journaux du serveur', async () => {
  const f = faux({ panne: `connexion perdue (corps: ${MDP})` });
  const ecrits: string[] = [];
  const origine = console.error;
  console.error = (...a: unknown[]) => { ecrits.push(a.map(String).join(' ')); };
  try {
    const r = await appeler(f, { action: 'mot_de_passe', id: 't', mot_de_passe: MDP });
    assert.deepEqual(r, { statut: 500, corps: { erreur: 'Erreur du serveur, réessayez.' } });
  } finally {
    console.error = origine;
  }
  assert.equal(ecrits.length, 1);
  assert.ok(ecrits[0].includes('connexion perdue'), ecrits[0]);
  assert.ok(!ecrits[0].includes(MDP), ecrits[0]);
});

test('refus de Supabase Auth (weak_password, 422) : 400 en français, rien d\'autre fait ni journalisé', async () => {
  const f = faux();
  const muet = console.error;
  console.error = () => {};
  try {
    const s: Services = { ...f.s, definirMotDePasse: async () => { throw new RefusSupabase(422, 'weak_password'); } };
    assert.deepEqual(await traiter('jeton-admin', { action: 'mot_de_passe', id: 't', mot_de_passe: MDP }, s),
      { statut: 400, corps: { erreur: 'Mot de passe refusé par Supabase : trop faible pour la règle de mot de passe du projet (Authentication, réglages des mots de passe).' } });
    const s2: Services = { ...f.s, creerCompte: async () => { throw new RefusSupabase(422, 'weak_password'); } };
    const r2 = await traiter('jeton-admin', { action: 'creer', email: 'x@test.local', nom: 'X', roles: ['lecture'], mot_de_passe: MDP }, s2);
    assert.equal(r2.statut, 400);
    const s3: Services = { ...f.s, creerCompte: async () => { throw new RefusSupabase(400, 'email_address_invalid'); } };
    assert.deepEqual(await traiter('jeton-admin', { action: 'creer', email: 'x@test.local', nom: 'X', roles: ['lecture'], mot_de_passe: MDP }, s3),
      { statut: 400, corps: { erreur: 'Adresse e-mail refusée par Supabase.' } });
    const s4: Services = { ...f.s, bannir: async () => { throw new RefusSupabase(422, 'code_inconnu'); } };
    assert.deepEqual(await traiter('jeton-admin', { action: 'tablette_perdue', id: 't' }, s4),
      { statut: 400, corps: { erreur: 'Supabase a refusé l\'opération (code code_inconnu). Rien n\'a été fait de plus ; réessayez, et si le refus continue, notez ce code.' } });
  } finally {
    console.error = muet;
  }
  assert.ok(!f.noms().includes('majProfil') && !f.noms().includes('journaliser'));
});

test('erreurSupabase : refus d\'Auth 4xx ⇒ RefusSupabase ; clé de service refusée (401/403), 5xx ou erreur de la base ⇒ panne', () => {
  const r = erreurSupabase('changement du mot de passe', { message: 'Password is known to be weak', status: 422, code: 'weak_password' });
  assert.ok(r instanceof RefusSupabase);
  assert.deepEqual([(r as RefusSupabase).statut, (r as RefusSupabase).code], [422, 'weak_password']);
  for (const e of [{ message: 'Invalid API key', status: 401 }, { message: 'not admin', status: 403, code: 'not_admin' },
    { message: 'down', status: 503 }, { message: 'violates check constraint', code: '23514' }]) {
    const x = erreurSupabase('mise à jour', e);
    assert.ok(!(x instanceof RefusSupabase), JSON.stringify(e));
    assert.equal(x.message, `mise à jour : ${e.message}`);
  }
});
