# Sauvegarde nocturne — GBM Relevé DAB

Chaque nuit à **02:30 (Brazzaville)**, GitHub Actions :

1. copie la base (comptes et données de l'application) ;
2. **la restaure dans une base vide et compare les nombres de lignes** : si la copie n'est pas restaurable, la nuit est en rouge et vous le voyez ; la copie de cette nuit-là est quand même gardée, **à part**, dans `base/non-verifiees/` (sans garantie : à n'utiliser qu'en dernier recours), pour qu'une panne du contrôle lui-même n'arrête pas toutes les sauvegardes ;
3. télécharge les photos qui manquent ;
4. envoie le tout dans un dépôt **privé** `Plexiaimmo/gbm-sauvegardes` (photos : toutes conservées ; base : les fichiers de plus de 30 jours sont retirés du dossier `base/`, **mais chaque sauvegarde reste dans l'historique git du dépôt privé pour toujours**, avec ses adresses courriel et mots de passe chiffrés, et le dépôt grossit chaque nuit). Les données vivent donc uniquement dans ce dépôt privé : n'en donnez l'accès à personne. Pour purger l'historique un jour (dépôt trop gros, ou fuite à effacer), le plus simple est de supprimer le dépôt `gbm-sauvegardes` puis d'en recréer un vide (étapes 1 et 2 ci-dessous, nouveau jeton) ; la sauvegarde repart de zéro la nuit suivante.

L'offre gratuite de Supabase n'a aucune sauvegarde automatique : sans ceci, une erreur ou une panne côté Supabase ferait perdre les données.

Le dépôt de l'application est public : les mots de passe et clés ne sont **jamais** écrits dans le code, uniquement dans les « secrets » de GitHub (que personne ne peut relire, même vous). Le journal d'exécution n'affiche que des nombres, des noms de tables et des codes d'erreur (SQLSTATE), jamais de contenu ni de message d'erreur (un message peut citer une valeur).

## À faire une seule fois (environ 15 minutes)

### 1. Créer le dépôt privé des sauvegardes
1. Connectez-vous à GitHub avec le compte **Plexiaimmo**.
2. Cliquez sur le **+** en haut à droite, puis **New repository**.
3. **Repository name** : `gbm-sauvegardes`.
4. Cochez **Private** (très important : ce dépôt contiendra les données de la banque).
5. Cochez **Add a README file** (le dépôt a ainsi un premier fichier ; l'outil d'envoi ne sait pas démarrer sur un dépôt totalement vide). Ne cochez rien d'autre.
6. Cliquez sur **Create repository**.

### 2. Créer le jeton d'accès limité à ce seul dépôt
1. Toujours sur GitHub : votre photo en haut à droite, **Settings**.
2. Tout en bas du menu de gauche : **Developer settings**, puis **Personal access tokens**, puis **Fine-grained tokens**.
3. **Generate new token**.
4. **Token name** : `sauvegarde-gbm`. **Expiration** : **1 year** (365 days). **Resource owner** : Plexiaimmo.
5. **Repository access** : **Only select repositories**, puis choisissez **Plexiaimmo/gbm-sauvegardes** (et aucun autre).
6. **Permissions** : ouvrez **Repository permissions**, trouvez **Contents** et choisissez **Read and write**. Laissez tout le reste sur « No access » (**Metadata** reste en lecture, c'est normal).
7. **Generate token**, puis **copiez le jeton tout de suite** (il commence par `github_pat_` ; il ne sera plus affiché).
8. Notez dans votre agenda : **renouveler ce jeton dans 11 mois**. À l'expiration, la sauvegarde passe en rouge avec « Secret manquant » ou un refus d'accès ; il suffit alors de refaire cette étape et de remplacer le secret.

### 3. Récupérer la chaîne de connexion de la base (Session pooler)
GitHub ne peut pas utiliser l'adresse « Direct connection » de Supabase (elle ne fonctionne qu'en IPv6). Il faut la chaîne **Session pooler**.
1. Ouvrez le tableau de bord Supabase, projet **gbm-maintenance-dab**.
2. Cliquez sur **Connect** (bouton en haut de la page).
3. Choisissez **Session pooler** (port **5432**, pas « Transaction pooler »).
4. Copiez la chaîne, elle ressemble à `postgresql://postgres.mkxhzdqdpwtnnjhoezfd:[YOUR-PASSWORD]@aws-0-eu-west-3.pooler.supabase.com:5432/postgres`.
5. Remplacez `[YOUR-PASSWORD]` (crochets compris) par le **mot de passe de la base**.

**Si vous ne connaissez pas le mot de passe de la base** : Supabase, **Project Settings** (roue dentée en bas à gauche) → **Database** → **Database password** → **Reset database password**. Choisissez un mot de passe avec **seulement des lettres et des chiffres** (les symboles comme `@` ou `#` cassent la chaîne de connexion), notez-le dans votre gestionnaire de mots de passe, puis enregistrez. L'application et le Bureau n'en dépendent pas (ils utilisent leurs propres clés) ; seuls des outils qui se connecteraient directement à la base avec l'ancien mot de passe seraient touchés.

### 4. Récupérer la clé de service
1. Supabase, **Project Settings** → **API Keys**.
2. Onglet **Legacy anon, service_role API keys** : à côté de **service_role**, cliquez **Reveal** puis copiez la clé (elle commence par `eyJ`). Si vous n'avez que la clé **secret** (commence par `sb_secret_`), elle convient aussi.
3. Cette clé donne tous les droits : ne la collez nulle part ailleurs que dans le secret GitHub ci-dessous.

### 5. Ajouter les trois secrets dans le dépôt public
1. GitHub, dépôt **Plexiaimmo/gbm-maintenance-dab** → **Settings** → **Secrets and variables** → **Actions**.
2. **New repository secret**, trois fois :

| Nom (exactement) | Valeur |
|---|---|
| `SUPABASE_DB_URL` | la chaîne Session pooler de l'étape 3, mot de passe rempli |
| `SUPABASE_SERVICE_ROLE_KEY` | la clé de l'étape 4 |
| `SAUVEGARDE_TOKEN` | le jeton de l'étape 2 (`github_pat_…`) |

3. Après l'enregistrement, la valeur n'est plus jamais affichée : c'est voulu.

### 6. Lancer une première fois à la main
1. Dépôt public → onglet **Actions** → dans la liste de gauche **Sauvegarde**.
2. **Run workflow** (à droite) → bouton vert **Run workflow**.
3. Attendez 2 à 5 minutes (rafraîchissez la page) et cliquez sur l'exécution.

**Quand tout va bien** : une coche verte, et dans le détail des étapes :
- « Les trois secrets sont présents. »
- « Sauvegarde de la base réalisée : 17 tables comptées… »
- **« Restauration de contrôle réussie : 17 tables (dont auth.users), … comptes identiques à la sauvegarde. »**
- « Photos dans le bucket : N ; … » puis « Sauvegarde du AAAA-MM-JJ envoyée. »
- « Sauvegarde complète et vérifiée. »

Dans le dépôt privé `gbm-sauvegardes`, vous voyez alors un dossier `base/` (fichiers `AAAA-MM-JJ.sql.gz` et `AAAA-MM-JJ.comptes.txt`) et un dossier `photos/`. Un dossier `base/non-verifiees/` n'apparaît qu'après une nuit où la restauration de contrôle a échoué (voir plus bas) ; il suit la même règle des 30 jours.

**Quand ça ne va pas**, l'étape en rouge dit en français ce qui manque :
- « Secret manquant : … » → étape 5.
- « adresse directe (IPv6) » → vous avez copié « Direct connection » : reprenez l'étape 3.
- « Connexion à la base impossible » → mot de passe ou chaîne de l'étape 3 incorrects.
- « Erreurs inattendues pendant la restauration » ou « comptes différents » → ne rien supprimer, **transmettre le texte de l'étape en rouge** : c'est justement ce que le contrôle est fait pour détecter. Le journal ne montre que les codes d'erreur (par exemple `2 × 42601`), jamais les messages, qui peuvent citer des données ; pour voir les messages, il faut reproduire la restauration en local (méthode A ci-dessous). La copie de cette nuit est rangée dans `base/non-verifiees/` : ce n'est pas une sauvegarde garantie, n'en partez que si aucune sauvegarde vérifiée (`base/`) ne convient.

Ensuite, la sauvegarde tourne seule chaque nuit. GitHub vous envoie un courriel si une exécution échoue ; regardez de temps en temps l'onglet **Actions** (une coche verte chaque matin) et la date du dernier fichier dans `gbm-sauvegardes/base/`.

> Remarque : GitHub suspend les tâches planifiées d'un dépôt public sans aucune activité pendant 60 jours. Si le dépôt reste inactif, réactivez-la dans l'onglet **Actions** (bandeau jaune) ou lancez-la à la main.

## Ce que contient la sauvegarde (et ce qui n'y est pas)

- **Dans la base sauvegardée** : toutes les tables de l'application (schéma `public`, avec leurs politiques de sécurité et fonctions) et tous les comptes (schéma `auth` : adresses, mots de passe chiffrés, sessions).
- **Photos** : tout le bucket `photos`, au même chemin `fiches/<fiche>/<photo>.jpg`. Une photo supprimée de Supabase reste dans la sauvegarde.
- **Hors sauvegarde** (se reconstruit depuis ce dépôt) : le bucket `photos` lui-même et ses règles d'accès (`supabase/migrations/0003_storage.sql`), la fonction `gerer-utilisateurs` (`supabase/functions/`) et ses réglages, la configuration de l'authentification (Supabase → Authentication → paramètres).

## Restaurer

Mettez d'abord les fichiers voulus de côté : dans `gbm-sauvegardes`, ouvrez `base/`, cliquez sur le dernier `AAAA-MM-JJ.sql.gz` puis **Download raw file** (ou `git clone` du dépôt privé). Le fichier `AAAA-MM-JJ.comptes.txt` à côté donne les nombres de lignes attendus.

### A. Dans un Postgres ordinaire (contrôle, ou consultation des données) — la méthode vérifiée chaque nuit
Il faut un Postgres 17 (le client `psql` 17) et le dépôt de l'application (pour les deux fichiers ci-dessous).
```bash
createdb restauration
psql -X -q -v ON_ERROR_STOP=1 -d restauration -f scripts/sauvegarde/roles_supabase.sql   # crée les rôles anon, authenticated, service_role…
gunzip -c AAAA-MM-JJ.sql.gz | psql -X -q -d restauration -f -
psql -X -At -d restauration -f scripts/sauvegarde/comptes.sql      # à comparer avec AAAA-MM-JJ.comptes.txt
```
Le seul message d'erreur normal est `schema "public" already exists` (sans conséquence).

### B. Dans un nouveau projet Supabase (reprise après perte du projet)
Ordre important : les données doivent être chargées **avant** les déclencheurs de l'application (sinon ils réécrivent les dates de réception, ajoutent des lignes au journal et les réglages de départ entrent en conflit avec ceux sauvegardés). La sauvegarde, elle, crée les tables, charge les données, puis crée les déclencheurs : c'est l'ordre voulu.
1. Créez un nouveau projet Supabase (région Paris), notez sa chaîne **Session pooler** (étape 3 ci-dessus). N'appliquez **aucune** migration pour l'instant.
2. Chargez la sauvegarde dans le schéma `public` encore vide : `gunzip -c AAAA-MM-JJ.sql.gz | psql -X -q "<chaîne Session pooler>" -f -`. Messages normaux : `schema "public" already exists`, ainsi que des erreurs « already exists » ou « duplicate key » sur les objets du schéma `auth` (par exemple `auth.schema_migrations`, déjà remplie par Supabase). Pour tout autre message, ne pas improviser : demander de l'aide avant de continuer.
3. Remettez la partie « stockage » qui n'est pas dans la sauvegarde : dans l'éditeur SQL, exécutez `supabase/migrations/0003_storage.sql` (bucket `photos` et règles d'accès), puis la règle `photos_lecture` de `supabase/migrations/0020_roles_cumulables.sql` (le bloc `drop policy photos_lecture on storage.objects; create policy photos_lecture …`, qui donne aussi la lecture des photos au rôle lecture). Ajoutez les trois règles `photos_interventions_*` de `supabase/migrations/0024_exploitation_schema.sql`, et la tâche pg_cron de la fin de `0025_appels_interventions.sql` (le bloc `do $$ … cron.schedule … $$;`). Ne rejouez aucune autre migration (la base les contient déjà). Déployez la fonction `gerer-utilisateurs`.
4. Rejouez les droits d'accès (la sauvegarde n'en contient aucun ; sans cette étape les fonctions seraient appelables par n'importe qui, même sans connexion) : `psql "<chaîne>" -X -v ON_ERROR_STOP=1 -f scripts/sauvegarde/privileges.sql` (fichier généré depuis les migrations, sans danger si on le rejoue).
5. Vérifiez : `psql "<chaîne>" -At -f scripts/sauvegarde/comptes.sql` doit redonner exactement `AAAA-MM-JJ.comptes.txt`.
6. Pointez les outils sur le nouveau projet : dans le dépôt public, remplacez `SUPABASE_URL` dans `.github/workflows/sauvegarde.yml`, puis mettez à jour les deux secrets Supabase (`SUPABASE_DB_URL` et `SUPABASE_SERVICE_ROLE_KEY`, étapes 3 à 5 ci-dessus) ; changez aussi l'adresse et la clé publique du projet dans la configuration de publication de l'application.
7. Remettez les photos (clé de service du **nouveau** projet), depuis le dossier `photos/` du dépôt privé :
```bash
export SUPABASE_URL="https://<nouveau-projet>.supabase.co"
read -rs CLE   # collez la clé service_role puis Entrée (rien ne s'affiche)
cd photos
find fiches -type f | while read -r f; do
  curl -sS -o /dev/null -w "%{http_code}\n" -X POST "$SUPABASE_URL/storage/v1/object/photos/$f" \
    -H "Authorization: Bearer $CLE" -H "x-upsert: true" \
    -H "Content-Type: $(file --mime-type -b "$f")" --data-binary @"$f"
done | sort | uniq -c    # tout doit être « 200 »
```
