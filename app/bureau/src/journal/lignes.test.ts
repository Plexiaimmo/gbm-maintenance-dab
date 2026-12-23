import { describe, expect, it } from 'vitest';
import { cibleLigne, decrireLigne } from './lignes';

const l = (objet: string, action: string, avant: Record<string, unknown> | null, apres: Record<string, unknown> | null) =>
  decrireLigne({ objet, action, avant, apres });

describe('decrireLigne', () => {
  it('décrit une création et une suppression', () => {
    expect(l('dab', 'creation', null, { id: 1 })).toBe('Création');
    expect(l('dab', 'suppression', { id: 1 }, null)).toBe('Suppression');
  });

  it('ne liste que les champs changés, dans l\'ordre alphabétique', () => {
    expect(l('dab', 'modification', { modele: 'ProCash', id: 1 }, { modele: 'CINEO C2550', id: 1 })).toBe('modele : ProCash → CINEO C2550');
    expect(l('dab', 'modification', { b: 1, a: 1 }, { b: 2, a: 3 })).toBe('a : 1 → 3 ; b : 1 → 2');
  });

  it('ignore les clés techniques maj_at et recu_at', () => {
    expect(l('dab', 'modification', { x: 'a', maj_at: '1', recu_at: '1' }, { x: 'b', maj_at: '2', recu_at: '2' })).toBe('x : a → b');
    expect(l('dab', 'modification', { maj_at: '1' }, { maj_at: '2' })).toBe('Aucun changement visible');
  });

  it('rend tableaux, vide et booléens en texte', () => {
    expect(l('profils', 'modification', { roles: ['a'], note: null }, { roles: ['a', 'b'], note: 'x' })).toBe('note : vide → x ; roles : a → a, b');
    expect(l('profils', 'modification', { actif: true }, { actif: false })).toBe('actif : true → false');
  });

  it('décrit les actions admin sur les utilisateurs en clair', () => {
    const u = (apres: Record<string, unknown>) => l('utilisateur', 'admin', null, apres);
    expect(u({ action: 'creer', nom: 'A', email: 'a@x.ca', roles: ['lecture'] })).toBe('Création du compte');
    expect(u({ action: 'roles', roles: ['superviseur', 'magasinier'] })).toBe('Rôles : superviseur, magasinier');
    expect(u({ action: 'desactiver' })).toBe('Désactivation');
    expect(u({ action: 'reactiver' })).toBe('Réactivation');
    expect(u({ action: 'mot_de_passe' })).toBe('Nouveau mot de passe provisoire');
    expect(u({ action: 'tablette_perdue', revoque_le: '2026-12-10' })).toBe('Tablette perdue : sessions coupées');
    expect(u({ action: 'supprimer', nom: 'A' })).toBe('Suppression du compte');
  });
});

describe('cibleLigne', () => {
  const noms = new Map([['u1', 'Chaker']]);
  const c = (objet: string, cle: string | null, avant: Record<string, unknown> | null, apres: Record<string, unknown> | null) =>
    cibleLigne({ objet, cle: cle as string, avant, apres }, noms);

  it('dab : le code', () => expect(c('dab', '5', null, { code: 'DAB-12' })).toBe('DAB-12'));
  it('utilisateur et profils : le nom via la table, sinon nom de la ligne, sinon inconnue', () => {
    expect(c('utilisateur', 'u1', null, { action: 'roles' })).toBe('Chaker');
    expect(c('profils', 'u2', null, { nom: 'Awa' })).toBe('Awa');
    expect(c('utilisateur', 'u3', null, { action: 'desactiver' })).toBe('Personne inconnue');
  });
  it('ligne supprimée : lit avant', () => expect(c('dab', '5', { code: 'DAB-9' }, null)).toBe('DAB-9'));
  it('banques : code puis nom ; sites : nom ; articles : pn ; parametres : cle ; checklist : libelle puis id', () => {
    expect(c('banques', '1', null, { code: 'BGFI', nom: 'BGFIBank' })).toBe('BGFI');
    expect(c('banques', '1', null, { nom: 'BGFIBank' })).toBe('BGFIBank');
    expect(c('sites', '1', null, { nom: 'Agence A' })).toBe('Agence A');
    expect(c('articles', '1', null, { pn: 'P-100' })).toBe('P-100');
    expect(c('parametres', 'seuil', null, { valeur: 1 })).toBe('seuil');
    expect(c('checklist_items', '7', null, { libelle: 'Vérifier' })).toBe('Vérifier');
    expect(c('checklist_items', '7', null, { id: 7 })).toBe('7');
  });
  it('repli sur la clé', () => {
    expect(c('dab', '5', null, {})).toBe('5');
    expect(c('inconnu', 'k', null, null)).toBe('k');
    expect(c('dab', null, null, null)).toBe('—');
  });
});
