import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { messageMotDePasse, MSG_MDP_CONFIRMATION } from './motDePasse';

const auth = vi.hoisted(() => ({ updateUser: vi.fn(), rpc: vi.fn() }));
vi.mock('../../src/supabase', () => ({ supabase: { auth: { updateUser: auth.updateUser }, rpc: auth.rpc } }));
import { NouveauMotDePasse } from './NouveauMotDePasse';

afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('messageMotDePasse : refus de Supabase en français, selon error.code', () => {
  it('codes connus', () => {
    expect(messageMotDePasse({ code: 'same_password', status: 422 })).toBe('Ce mot de passe est celui que vous avez déjà : choisissez-en un nouveau.');
    expect(messageMotDePasse({ code: 'weak_password', status: 422 })).toBe('Mot de passe refusé : trop faible. Allongez-le et mélangez lettres, chiffres et symboles.');
    expect(messageMotDePasse({ code: 'reauthentication_needed', status: 400 })).toMatch(/^Pour changer de mot de passe, reconnectez-vous/);
    expect(messageMotDePasse({ name: 'AuthSessionMissingError', status: 400 })).toBe('Votre session a expiré : déconnectez-vous puis reconnectez-vous.');
    expect(messageMotDePasse({ code: 'session_not_found', status: 403 })).toBe('Votre session a expiré : déconnectez-vous puis reconnectez-vous.');
  });
  it('panne réseau ou serveur : pas un refus du mot de passe', () => {
    expect(messageMotDePasse({ name: 'AuthRetryableFetchError', status: 0 })).toMatch(/^Le serveur ne répond pas/);
    expect(messageMotDePasse({ status: 503 })).toMatch(/^Le serveur ne répond pas/);
  });
  it('tout autre refus : message générique en français, jamais le texte anglais de Supabase', () => {
    const m = messageMotDePasse({ code: 'quelque_chose', status: 400, message: 'Something went wrong' });
    expect(m).toBe("Le mot de passe n'a pas pu être enregistré. Réessayez ; si cela continue, prévenez un administrateur.");
    expect(messageMotDePasse(null)).toBe(m);
  });
});

describe('NouveauMotDePasse', () => {
  const saisir = (mdp: string) => {
    fireEvent.change(screen.getByLabelText('Nouveau mot de passe'), { target: { value: mdp } });
    fireEvent.change(screen.getByLabelText('Confirmez le mot de passe'), { target: { value: mdp } });
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
  };
  it('affiche le refus en français (same_password), pas le message anglais', async () => {
    auth.updateUser.mockResolvedValue({ error: { code: 'same_password', status: 422, message: 'New password should be different from the old password.' } });
    render(<NouveauMotDePasse termine={vi.fn()} deconnecter={vi.fn()} />);
    saisir('Abcdefgh1234');
    expect((await screen.findByRole('alert')).textContent).toBe('Ce mot de passe est celui que vous avez déjà : choisissez-en un nouveau.');
  });
  it('réessai après un échec de la confirmation : le mot de passe déjà enregistré n\'est pas renvoyé', async () => {
    auth.updateUser.mockResolvedValue({ error: null });
    auth.rpc.mockResolvedValueOnce({ error: { code: '500', message: 'boom' } }).mockResolvedValueOnce({ error: null });
    const termine = vi.fn();
    render(<NouveauMotDePasse termine={termine} deconnecter={vi.fn()} />);
    saisir('Abcdefgh1234');
    expect((await screen.findByRole('alert')).textContent).toBe(MSG_MDP_CONFIRMATION);
    fireEvent.click(screen.getByRole('button', { name: 'Enregistrer' }));
    await waitFor(() => expect(termine).toHaveBeenCalledOnce());
    expect(auth.updateUser).toHaveBeenCalledOnce();
    expect(auth.rpc).toHaveBeenCalledTimes(2);
  });
});
