import { describe, expect, it, vi } from 'vitest';

const etat: { session: unknown } = { session: null };
vi.mock('../supabase', () => ({ supabase: { auth: { getSession: async () => ({ data: { session: etat.session } }) } } }));
const { exigerSession } = await import('./session');

describe('écrans du bureau sans session valide', () => {
  it('session expirée : erreur claire au lieu d’un tableau vide (0 / 0 DAB)', async () => {
    etat.session = null;
    await expect(exigerSession()).rejects.toThrow(/session a expiré/i);
  });
  it('session valide : rien à signaler', async () => {
    etat.session = { user: { id: 'u' } };
    await expect(exigerSession()).resolves.toBeUndefined();
  });
});
