import { describe, expect, it } from 'vitest';
import { alerteQuotas } from './quotas';

describe('alerteQuotas', () => {
  it('alerte les photos à 71 %', () => {
    expect(alerteQuotas({ base_octets: 1e6, photos_octets: 712e6 })).toBe('Photos : 712 Mo sur 1 Go (71 %). Prévoir l\'offre Pro (25 $/mois).');
  });
  it('alerte la base (500 Mo)', () => {
    expect(alerteQuotas({ base_octets: 360e6, photos_octets: 0 })).toBe('Base : 360 Mo sur 500 Mo (72 %). Prévoir l\'offre Pro (25 $/mois).');
  });
  it('donne null sous 70 %', () => {
    expect(alerteQuotas({ base_octets: 349e6, photos_octets: 699e6 })).toBeNull();
    expect(alerteQuotas({ base_octets: 1e6, photos_octets: 690e6 })).toBeNull();
  });
  it('alerte exactement à 70 % et arrondit vers le bas', () => {
    expect(alerteQuotas({ base_octets: 0, photos_octets: 700e6 })).toContain('(70 %)');
    expect(alerteQuotas({ base_octets: 0, photos_octets: 799_999_999 })).toContain('(79 %)');
  });
  it('une ligne par quota dépassé', () => {
    expect(alerteQuotas({ base_octets: 400e6, photos_octets: 800e6 })?.split('\n')).toHaveLength(2);
  });
});
