import { expect, it } from 'vitest';
import { espace } from './espace';
it('le relevé reste pour le consultant, l\'admin et le superviseur, même sans la nouvelle colonne roles', () => {
  for (const r of ['consultant', 'admin', 'superviseur']) { expect(espace([], r)).toBe('releve'); expect(espace([r], r)).toBe('releve'); }
  expect(espace([], null)).toBe('releve');
});
it('le technicien a son espace, cumulé ou non ; la magasinière a son magasin en ligne, la lecture va au Bureau', () => {
  expect(espace(['technicien'], 'technicien')).toBe('technicien');
  expect(espace(['technicien', 'superviseur'], 'superviseur')).toBe('technicien');
  expect(espace(['magasinier'], 'magasinier')).toBe('magasin'); expect(espace(['magasinier', 'lecture'], 'magasinier')).toBe('magasin'); expect(espace(['lecture'], 'lecture')).toBe('bureau');
});
