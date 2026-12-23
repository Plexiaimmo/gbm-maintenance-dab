// Session du Bureau séparée de celle du Terrain : la règle d'alias de vite.bureau.config.ts doit détourner tous les
// imports du client du Terrain, et seulement eux ; le Bureau ne se déconnecte que localement.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { aliasClientSupabase } from '../../vite.bureau.config';

const app = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const clientTerrain = join(app, 'src/supabase');

function fichiers(dossier: string): string[] {
  return readdirSync(dossier, { withFileTypes: true }).flatMap((e) => {
    const chemin = join(dossier, e.name);
    if (e.isDirectory()) return fichiers(chemin);
    return /\.tsx?$/.test(e.name) ? [chemin] : [];
  });
}
const sources = [...fichiers(join(app, 'src')), ...fichiers(join(app, 'bureau/src'))];

/** Imports relatifs (statiques, dynamiques, export … from) de chaque fichier. */
function importsRelatifs(f: string): string[] {
  const texte = readFileSync(f, 'utf8');
  return [...texte.matchAll(/(?:from|import)\s*\(?\s*'(\.{1,2}\/[^']+)'/g)].map((m) => m[1]);
}

describe('session du Bureau', () => {
  it('tout import du client du Terrain est détourné vers celui du Bureau, et aucun autre', () => {
    let detournes = 0;
    for (const f of sources) {
      for (const spec of importsRelatifs(f)) {
        const cible = resolve(dirname(f), spec).replace(/\.ts$/, '');
        const versClientTerrain = cible === clientTerrain;
        expect(aliasClientSupabase.find.test(spec), `${f.slice(app.length)} : ${spec}`).toBe(versClientTerrain);
        if (versClientTerrain) detournes++;
      }
    }
    expect(detournes).toBeGreaterThanOrEqual(5); // Bureau (App, Connexion, NouveauMotDePasse, Journal, api) et Terrain (donnees…)
  });

  it('le client du Bureau a sa propre clé de session', () => {
    expect(aliasClientSupabase.replacement).toBe(join(app, 'bureau/src/client-supabase.ts'));
    const client = readFileSync(aliasClientSupabase.replacement, 'utf8');
    expect(client).toMatch(/storageKey: CLE_SESSION_BUREAU/);
    expect(client).toMatch(/CLE_SESSION_BUREAU = 'gbm-bureau-session'/);
    expect(readFileSync(join(app, 'src/supabase.ts'), 'utf8')).not.toMatch(/storageKey/); // le Terrain garde la clé par défaut
  });

  it('le Bureau ne se déconnecte que localement (jamais toutes les sessions de la personne)', () => {
    const appels = fichiers(join(app, 'bureau/src'))
      .filter((f) => !f.endsWith('.test.ts'))
      .flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/signOut\(([^)]*)\)/g)].map((m) => m[1].trim()));
    expect(appels.length).toBeGreaterThan(0);
    for (const a of appels) expect(a).toBe("{ scope: 'local' }");
  });
});
