/** Quel espace ouvrir sur la tablette selon les rôles. Le relevé (consultant, admin, superviseur) reste comme avant. */
export type Espace = 'releve' | 'technicien' | 'magasin' | 'bureau';
export function espace(roles: string[], rolePrincipal: string | null): Espace {
  if (roles.includes('technicien')) return 'technicien';
  const r = roles.length ? roles : rolePrincipal ? [rolePrincipal] : [];
  if (r.length && r.every((x) => x === 'magasinier' || x === 'lecture')) return r.includes('magasinier') ? 'magasin' : 'bureau';
  return rolePrincipal === 'technicien' ? 'technicien' : 'releve';
}
export function lireRoles(): string[] {
  try { const r = JSON.parse(localStorage.getItem('roles') ?? '[]') as unknown; return Array.isArray(r) ? r.filter((x): x is string => typeof x === 'string') : []; } catch { return []; }
}
export const memoriserRoles = (r: string[]) => localStorage.setItem('roles', JSON.stringify(r));
