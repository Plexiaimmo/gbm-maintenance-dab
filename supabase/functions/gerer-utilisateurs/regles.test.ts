import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ROLES, validerCreation, validerRoles, validerMotDePasse, protegerAdmins, CUMUL_CONSULTANT } from './regles.ts';

const ok = { email: 'chaker@exemple.com', nom: 'Chaker', roles: ['consultant'], mot_de_passe: 'Abcdefgh12' };

test('les six rôles, dans cet ordre', () =>
  assert.deepEqual([...ROLES], ['admin', 'superviseur', 'technicien', 'magasinier', 'consultant', 'lecture']));

test('création valide acceptée', () => assert.equal(validerCreation(ok), null));
test('création à plusieurs rôles acceptée', () =>
  assert.equal(validerCreation({ ...ok, roles: ['technicien', 'magasinier'] }), null));
test('aucun rôle refusé', () => {
  assert.equal(validerCreation({ ...ok, roles: [] }), 'Choisissez au moins un rôle.');
  assert.equal(validerCreation({ ...ok, roles: undefined }), 'Choisissez au moins un rôle.');
});
test('rôle inconnu refusé, nommé dans le message', () =>
  assert.equal(validerCreation({ ...ok, roles: ['technicien', 'chef'] }), 'Rôle inconnu : chef.'));
test('mêmes messages qu\'avant pour le nom, l\'e-mail et le mot de passe', () => {
  assert.equal(validerCreation({ ...ok, nom: ' ' }), 'Le nom est obligatoire.');
  assert.equal(validerCreation({ ...ok, email: 'chaker@' }), 'Adresse e-mail invalide.');
  assert.equal(validerCreation({ ...ok, mot_de_passe: 'court1' }), 'Le mot de passe doit faire au moins 10 caractères.');
});
test('consultant non cumulable avec admin ou superviseur (la tablette ne lit qu\'un rôle), à la création comme au changement', () => {
  assert.match(CUMUL_CONSULTANT, /tablette/);
  for (const roles of [['consultant', 'admin'], ['superviseur', 'consultant'], ['consultant', 'admin', 'superviseur', 'lecture']]) {
    assert.equal(validerRoles(roles), CUMUL_CONSULTANT, roles.join(','));
    assert.equal(validerCreation({ ...ok, roles }), CUMUL_CONSULTANT, roles.join(','));
  }
  // Cumuls sans risque : le rôle principal reste consultant (ou consultant absent)
  for (const roles of [['consultant'], ['consultant', 'technicien'], ['consultant', 'magasinier', 'lecture'], ['admin', 'superviseur']]) {
    assert.equal(validerRoles(roles), null, roles.join(','));
  }
});
test('rôles et mot de passe validés seuls (modification, réinitialisation)', () => {
  assert.equal(validerRoles(['lecture']), null);
  assert.equal(validerRoles('admin'), 'Choisissez au moins un rôle.');
  assert.equal(validerRoles(['admin', 'chef']), 'Rôle inconnu : chef.');
  assert.equal(validerMotDePasse('Abcdefgh12'), null);
  assert.equal(validerMotDePasse('Abcdefgh1'), 'Le mot de passe doit faire au moins 10 caractères.');
  assert.equal(validerMotDePasse(undefined), 'Le mot de passe doit faire au moins 10 caractères.');
});

// Deux admins actifs (a, b), un admin inactif (i), un superviseur (s)
const etat = [
  { id: 'a', roles: ['admin'], actif: true },
  { id: 'b', roles: ['admin', 'superviseur'], actif: true },
  { id: 'i', roles: ['admin'], actif: false },
  { id: 's', roles: ['superviseur'], actif: true },
];

test('un admin qui s\'enlève le rôle admin est refusé', () =>
  assert.equal(protegerAdmins(etat, 'a', 'a', { roles: ['superviseur'] }), 'Vous ne pouvez pas vous retirer le rôle admin.'));
test('un admin qui change ses autres rôles en gardant admin est accepté', () =>
  assert.equal(protegerAdmins(etat, 'b', 'b', { roles: ['admin'] }), null));
test('un admin qui se désactive est refusé', () =>
  assert.equal(protegerAdmins(etat, 'a', 'a', { actif: false }), 'Vous ne pouvez pas désactiver votre propre compte.'));
test('désactiver le dernier admin actif est refusé', () => {
  const seul = [{ id: 'a', roles: ['admin'], actif: true }, { id: 's', roles: ['superviseur'], actif: true }];
  assert.equal(protegerAdmins(seul, 's', 'a', { actif: false }), 'Il doit rester au moins un admin actif.');
  assert.equal(protegerAdmins(seul, 's', 'a', { roles: ['superviseur'] }), 'Il doit rester au moins un admin actif.');
});
test('retirer admin à un autre quand il reste un autre admin actif est accepté', () => {
  assert.equal(protegerAdmins(etat, 'a', 'b', { roles: ['superviseur'] }), null);
  assert.equal(protegerAdmins(etat, 'a', 'b', { actif: false }), null);
});
test('un admin inactif ne compte pas comme « dernier admin »', () => {
  const sansB = etat.filter((p) => p.id !== 'b');
  // il reste i (admin mais inactif) : a ne peut pas perdre admin, même par un tiers
  assert.equal(protegerAdmins(sansB, 's', 'a', { roles: ['lecture'] }), 'Il doit rester au moins un admin actif.');
  assert.equal(protegerAdmins(sansB, 's', 'a', { actif: false }), 'Il doit rester au moins un admin actif.');
});
test('modifier un non-admin n\'est jamais bloqué par la règle', () => {
  assert.equal(protegerAdmins(etat, 'a', 's', { roles: ['lecture'] }), null);
  assert.equal(protegerAdmins(etat, 'a', 's', { actif: false }), null);
  assert.equal(protegerAdmins(etat, 'a', 'i', { roles: ['lecture'] }), null);
});
