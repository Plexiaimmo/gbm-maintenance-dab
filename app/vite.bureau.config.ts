import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const dossierApp = dirname(fileURLToPath(import.meta.url));

/**
 * Le client Supabase du Terrain (src/supabase.ts) est remplacé, dans le Bureau seulement, par celui du Bureau
 * (bureau/src/client-supabase.ts, sa propre clé de session). `find` reconnaît les chemins relatifs qui y mènent,
 * depuis le Bureau (../../src/supabase, ../../../src/supabase) comme depuis les modules du Terrain qu'il reprend
 * (../supabase, ../../supabase) ; bureau/src/session.test.ts vérifie qu'il n'en manque aucun et qu'aucun autre import
 * n'est détourné. Aucun fichier du Terrain ne change : sa construction (vite.config.ts) n'utilise pas cette règle.
 */
export const aliasClientSupabase = {
  find: /^(?:\.{1,2}\/)+(?:src\/)?supabase$/,
  replacement: resolve(dossierApp, 'bureau/src/client-supabase.ts'),
};

// Le Bureau : application de bureau, en ligne seulement, sans service worker.
export default defineConfig({
  root: 'bureau',
  envDir: resolve(dossierApp),
  base: `${process.env.BASE_PATH ?? '/'}bureau/`,
  plugins: [react()],
  resolve: { alias: [aliasClientSupabase] },
  build: { outDir: '../dist-bureau', emptyOutDir: true },
});
