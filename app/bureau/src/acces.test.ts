import { describe, expect, it } from 'vitest';
import { accesBureau, ongletsBureau, profilARecharger } from './acces';

describe('accesBureau', () => {
  it('refuse technicien et consultant seuls', () => {
    expect(accesBureau(['technicien'])).toBe(false);
    expect(accesBureau(['consultant'])).toBe(false);
  });
  it('accepte admin, superviseur, lecture, magasinier (même combiné)', () => {
    expect(accesBureau(['technicien', 'magasinier'])).toBe(true);
    expect(accesBureau(['admin'])).toBe(true);
    expect(accesBureau(['superviseur'])).toBe(true);
    expect(accesBureau(['lecture'])).toBe(true);
  });
});

describe('ongletsBureau', () => {
  const pilotage = ['appels', 'fiches', 'preventif', 'stock', 'indicateurs', 'suivi', 'synthese'];
  it('superviseur et lecture : tout le pilotage, sans administration', () => { expect(ongletsBureau(['superviseur'])).toEqual(pilotage); expect(ongletsBureau(['lecture'])).toEqual(pilotage); });
  it('admin : tout', () => expect(ongletsBureau(['admin'])).toEqual([...pilotage, 'referentiel', 'utilisateurs', 'journal']));
  it('magasinier seul : le magasin ; cumulé avec superviseur : une seule fois', () => {
    expect(ongletsBureau(['magasinier'])).toEqual(['stock']);
    expect(ongletsBureau(['magasinier', 'superviseur'])).toEqual(pilotage);
  });
});

describe('profilARecharger', () => {
  it('première connexion ou autre compte : relire', () => {
    expect(profilARecharger(null, 'u1')).toBe(true);
    expect(profilARecharger('u1', 'u2')).toBe(true);
  });
  it('même utilisateur (jeton renouvelé, retour sur l\'onglet, mise à jour) : ne pas relire', () => expect(profilARecharger('u1', 'u1')).toBe(false));
  it('déconnecté : rien à relire', () => expect(profilARecharger('u1', null)).toBe(false));
});
