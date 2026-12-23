// Compatibilité : la validation d'une création vit désormais dans regles.ts (rôles cumulables).
export { ROLES, validerCreation as valider } from './regles.ts';
export type Corps = { email?: string; nom?: string; roles?: string[]; mot_de_passe?: string };
