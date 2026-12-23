import { describe, expect, it } from 'vitest';
import { chrono, duree, manques, pointsPour, preventifARouvrir, trierAppels } from './regles';
import { nouvelleIntervention } from './gestes';
import type { ChecklistItem } from '../domaine/types';

const T = Date.parse('2027-01-18T10:00:00Z'), dans = (h: number) => new Date(T + h * 3600_000).toISOString();
describe('chronos', () => {
  it('montre l\'arrivée, puis la remise en service, puis le retard, et la pause', () => {
    expect(chrono({ statut: 'recu', echeance_arrivee: dans(3), echeance_remise: dans(9) }, T)).toEqual({ texte: 'Arriver dans 3 h 00', ton: 'ok' });
    expect(chrono({ statut: 'en_cours', echeance_arrivee: null, echeance_remise: dans(1) }, T)?.ton).toBe('attention');
    expect(chrono({ statut: 'pris', echeance_remise: dans(-2) }, T)).toEqual({ texte: 'Remettre en service : retard de 2 h 00', ton: 'nok' });
    expect(chrono({ statut: 'en_attente', echeance_remise: dans(-2) }, T)?.ton).toBe('pause');
  });
  it('durées lisibles', () => { expect(duree(65 * 60000)).toBe('1 h 05'); expect(duree(26 * 3600_000)).toBe('1 j 2 h'); });
  it('critique d\'abord, puis l\'échéance la plus proche ; deux appels sans échéance ne cassent pas le tri', () => {
    const a = (id: string, priorite: 'critique' | 'normale', e: string | null) => ({ id, priorite, echeance_remise: e, appele_at: dans(0) });
    expect(trierAppels([a('n2', 'normale', null), a('n3', 'normale', null), a('n1', 'normale', dans(1)), a('c', 'critique', dans(9))]).map((x) => x.id)).toEqual(['c', 'n1', 'n2', 'n3']);
  });
});
describe('preuves minimales', () => {
  const i = () => nouvelleIntervention({ type: 'curatif', dab_id: 'd', appel_id: 'a' }, 'moi'); const oui = () => true;
  it('une fiche complète peut se terminer', () => {
    const x = { ...i(), diagnostic: { module: 'pc', cause: 'usure' }, resultat: 'repare' as const, test_ok: true, cloture: { motif_absence: 'absent' } };
    expect(manques(x, new Set(['arrivee', 'apres']), [], oui)).toEqual([]);
  });
  it('une pièce posée exige la pièce retirée ou un motif, sauf si elle n\'est pas réparable', () => {
    const x = { ...i(), pieces: [{ id: 'p', pose_pn: 'X', pose_sn: '1' }] };
    expect(manques(x, new Set(), [], oui).some((m) => m.etape === 'pieces')).toBe(true);
    expect(manques(x, new Set(), [], () => false).some((m) => m.etape === 'pieces')).toBe(false);
    expect(manques({ ...x, pieces: [{ ...x.pieces[0], motif_non_retour: 'banque' }] }, new Set(), [], oui).some((m) => m.etape === 'pieces')).toBe(false);
  });
  it('préventif lié : ni photo d\'arrivée ni signature redemandées ; un NOK veut un commentaire et une photo', () => {
    const p = [{ id: 'E', libelle: 'Ventilation', modele: 'Tous', actif: true, ordre: 1 } as ChecklistItem];
    const x = { ...nouvelleIntervention({ type: 'preventif', dab_id: 'd', liee_a: 'c' }, 'moi'), reponses: [{ item_id: 'E', valeur: 'NOK' as const }] };
    expect(manques(x, new Set(), p, oui).map((m) => m.texte)).toEqual(['Commentaire : Ventilation', 'Photo : Ventilation']);
  });
  it('les points d\'une autre marque ne sortent pas', () => {
    const l = [['a', 'Tous'], ['b', 'Wincor'], ['c', 'GRG']].map(([id, modele], n) => ({ id, modele, actif: true, ordre: n }) as ChecklistItem);
    expect(pointsPour(l, 'Wincor', null).map((x) => x.id)).toEqual(['a', 'b']);
  });
});
it('une fiche préventive d\'un mois passé n\'empêche pas celle du mois', () => {
  const f = (statut: 'terminee' | 'sur_site', arrivee_at: string) => [{ id: 'x', dab_id: 'd', statut, arrivee_at }];
  expect(preventifARouvrir(f('terminee', '2026-12-20'), 'd', '2027-01-01')).toBeUndefined(); expect(preventifARouvrir(f('terminee', '2027-01-05'), 'd', '2027-01-01')).toBeTruthy(); expect(preventifARouvrir(f('sur_site', '2026-12-31'), 'd', '2027-01-01')).toBeTruthy();
});
it('une pièce retirée sans numéro, et une arrivée jamais notée, empêchent de terminer', () => {
  const i = { ...nouvelleIntervention({ type: 'curatif', dab_id: 'd', appel_id: 'a' }, 'moi', true), pieces: [{ id: 'p', retrait_pn: 'X' }] };
  const t = manques(i, new Set(), [], () => true).map((m) => m.texte); expect(t).toContain('Numéro de la pièce retirée'); expect(t).toContain('Votre arrivée sur site');
});
