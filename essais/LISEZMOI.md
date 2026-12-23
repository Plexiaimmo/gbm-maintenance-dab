# Essais de bout en bout

Une pile Supabase jetable sur la machine (Postgres, serveur de connexion GoTrue, API PostgREST, fonction `gerer-utilisateurs`), et de vrais parcours dans Chrome. Données fictives seulement, aucun accès à la vraie base.

1. Une fois : dans `/opt/pile`, décompresser `postgrest` v12.2.3 (dépôt PostgREST/postgrest) et `auth` v2.170.0 (dépôt supabase/auth). Postgres 16, Node 22 et Playwright sont nécessaires.
2. `bash essais/pile.sh demarrer`
3. `node essais/parcours.mjs [dossier des captures]` : appel, visite sans réseau, pièces, renvoi, validation, retour, atelier, préventif, relevé du consultant, petits écrans.
4. `bash essais/pile.sh demarrer && node essais/cas-difficiles.mjs` : création hors ligne, concurrence, fraude, compte désactivé.
5. `bash essais/pile.sh arreter`

La passerelle imite seulement le stockage des photos ; les droits y sont vérifiés par la vraie règle de `storage.objects`.
