# GBM Maintenance DAB

Deux applications sur une même base de données Supabase :

- **Terrain** (tablette, installable depuis Chrome, fonctionne sans réseau) : appels, dépannages, préventifs et pièces des techniciens ; relevé des DAB Wincor du consultant. Adresse : https://plexiaimmo.github.io/gbm-maintenance-dab/
- **Bureau** (ordinateur, en ligne) : appels, validation des fiches, préventif, magasin, indicateurs, référentiel, utilisateurs, journal. Adresse : https://plexiaimmo.github.io/gbm-maintenance-dab/bureau/

Dossiers :
- `app/` : les deux applications (React, TypeScript, Vite) ; le Bureau est dans `app/bureau/`.
- `supabase/` : migrations, tests SQL, fonction serveur `gerer-utilisateurs`.
- `scripts/` : préparation des données, publication (garde-fou horaire), sauvegarde.
- `essais/` : pile Supabase locale et parcours complets dans Chrome.
- `docs/` : exploitation, sauvegarde, essai du 29/11, guide du consultant.

Commandes (dans `app/`) : `npm ci`, `npm test`, `npm run build` (Terrain), `npm run build:bureau`, `npm run dev` / `npm run dev:bureau`. Tests SQL : `bash supabase/tests/local/lancer.sh`. Liste complète : `docs/exploitation.md`, section Tests.

Publication : à chaque envoi sur `main`, GitHub Actions construit les deux applications et les publie sur GitHub Pages. Un garde-fou refuse de changer le Terrain entre 9 h et 17 h à Brazzaville (déblocage manuel : Actions, Run workflow, « forcer »). Le Bureau seul se publie à tout moment. Détails : `docs/exploitation.md`.
