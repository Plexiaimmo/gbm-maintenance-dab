import { describe, expect, it } from 'vitest';
import { genererMotDePasse, graceApresDesactivation, libelleRole, ROLES, statutUtilisateur, texteDesactivation } from './modele';

const actif = { actif: true, desactive_le: null, revoque_le: null };

describe('statutUtilisateur', () => {
  it('actif', () => {
    expect(statutUtilisateur(actif, new Date('2026-12-12T09:00:00Z'))).toEqual({ libelle: 'Actif', ton: 'ok' });
  });
  it('désactivé depuis moins de 7 jours : envoi possible jusqu\'au JJ/MM', () => {
    const u = { actif: false, desactive_le: '2026-12-10T10:00:00Z', revoque_le: null };
    expect(statutUtilisateur(u, new Date('2026-12-12T09:00:00Z'))).toEqual({ libelle: "Désactivé — envoi possible jusqu'au 17/12", ton: 'attention' });
  });
  it('désactivé depuis 7 jours ou plus', () => {
    const u = { actif: false, desactive_le: '2026-12-10T10:00:00Z', revoque_le: null };
    expect(statutUtilisateur(u, new Date('2026-12-17T10:00:00Z'))).toEqual({ libelle: 'Désactivé', ton: 'alerte' });
    expect(statutUtilisateur({ actif: false, desactive_le: null, revoque_le: null }, new Date('2026-12-12T09:00:00Z')).libelle).toBe('Désactivé');
  });
  it('tablette perdue sur un compte actif : la base date coupure et désactivation à la même heure', () => {
    const u = { actif: false, desactive_le: '2026-12-11T15:00:00.123456+00:00', revoque_le: '2026-12-11T15:00:00.123456+00:00' };
    expect(statutUtilisateur(u, new Date('2026-12-12T09:00:00Z'))).toEqual({ libelle: 'Tablette perdue — sessions coupées le 11/12', ton: 'alerte' });
  });
  it('désactivation ordinaire après une tablette perdue puis une réactivation : pas « Tablette perdue »', () => {
    // revoque_le est gardé à la réactivation ; la désactivation suivante est postérieure à la coupure
    const u = { actif: false, desactive_le: '2026-12-20T10:00:00Z', revoque_le: '2026-12-11T15:00:00Z' };
    expect(statutUtilisateur(u, new Date('2026-12-21T09:00:00Z'))).toEqual({ libelle: "Désactivé — envoi possible jusqu'au 27/12", ton: 'attention' });
    expect(statutUtilisateur(u, new Date('2026-12-28T09:00:00Z'))).toEqual({ libelle: 'Désactivé', ton: 'alerte' });
  });
  it('réactivé après une tablette perdue : « Actif »', () => {
    expect(statutUtilisateur({ actif: true, desactive_le: null, revoque_le: '2026-12-11T15:00:00Z' }, new Date('2026-12-12T09:00:00Z')))
      .toEqual({ libelle: 'Actif', ton: 'ok' });
  });
  it('tablette perdue : prioritaire sur la désactivation', () => {
    const u = { actif: false, desactive_le: '2026-12-10T10:00:00Z', revoque_le: '2026-12-11T15:00:00Z' };
    expect(statutUtilisateur(u, new Date('2026-12-12T09:00:00Z'))).toEqual({ libelle: 'Tablette perdue — sessions coupées le 11/12', ton: 'alerte' });
  });
});

describe('désactivation : 7 jours pour les seuls rôles de saisie', () => {
  it('rôle principal de saisie (consultant, technicien, magasinier) : délai de grâce', () => {
    for (const r of [['consultant'], ['technicien'], ['magasinier'], ['technicien', 'magasinier'], ['magasinier', 'lecture'], ['consultant', 'technicien']]) {
      expect(graceApresDesactivation(r), r.join(',')).toBe(true);
    }
  });
  it('admin, superviseur, lecture (et tout cumul où ils priment) : accès perdu tout de suite', () => {
    for (const r of [['admin'], ['superviseur'], ['lecture'], ['magasinier', 'superviseur'], ['admin', 'technicien'], []]) {
      expect(graceApresDesactivation(r), r.join(',')).toBe(false);
    }
  });
  it('statut : pas d\'« envoi possible » pour un superviseur désactivé', () => {
    const u = { actif: false, desactive_le: '2026-12-10T10:00:00Z', revoque_le: null };
    expect(statutUtilisateur({ ...u, roles: ['magasinier', 'superviseur'] }, new Date('2026-12-12T09:00:00Z'))).toEqual({ libelle: 'Désactivé', ton: 'alerte' });
    expect(statutUtilisateur({ ...u, roles: ['magasinier'] }, new Date('2026-12-12T09:00:00Z')).libelle).toBe("Désactivé — envoi possible jusqu'au 17/12");
  });
  it('texte de confirmation conforme à ce qui se passe', () => {
    expect(texteDesactivation('Chaker', ['consultant'], 2)).toBe(
      "Chaker a 2 fiches non validées. Désactiver ce compte ? Une nouvelle connexion ne donnera plus accès à rien ; la tablette déjà connectée pourra encore envoyer son travail pendant 7 jours.");
    expect(texteDesactivation('Denise', ['magasinier'], 0)).toBe(
      "Denise n'a aucune fiche non validée. Désactiver ce compte ? Une nouvelle connexion ne donnera plus accès à rien ; la tablette déjà connectée pourra encore envoyer son travail pendant 7 jours.");
    expect(texteDesactivation('Bruno', ['superviseur'], 1)).toBe(
      "Bruno a 1 fiche non validée. Désactiver ce compte ? Bruno perdra l'accès immédiatement.");
    expect(texteDesactivation('Direction', ['lecture'], 0)).toBe(
      "Direction n'a aucune fiche non validée. Désactiver ce compte ? Direction perdra l'accès immédiatement.");
  });
});

describe('libelleRole', () => {
  it('libellés français', () => {
    expect(ROLES.map(libelleRole)).toEqual(['Administrateur', 'Superviseur', 'Technicien', 'Magasinier', 'Consultant', 'Lecture seule']);
    expect(libelleRole('lecture')).toBe('Lecture seule');
  });
});

describe('genererMotDePasse', () => {
  it('12 caractères, sans caractères ambigus, au moins un chiffre et une lettre', () => {
    for (let i = 0; i < 200; i++) {
      const m = genererMotDePasse();
      expect(m).toHaveLength(12);
      expect(m).not.toMatch(/[0O1lI]/);
      expect(m).toMatch(/[0-9]/);
      expect(m).toMatch(/[A-Za-z]/);
    }
  });
  it('utilise la source aléatoire fournie (déterministe), même quand elle ne donne que des chiffres', () => {
    const m = genererMotDePasse(() => 0);
    expect(m).toHaveLength(12);
    expect(m).toMatch(/[A-Za-z]/);
    expect(m).toMatch(/[0-9]/);
  });
});
