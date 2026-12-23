#!/usr/bin/env bash
# Restaure une sauvegarde de base dans un Postgres VIDE, puis compare les comptes avec ceux relevés à la sauvegarde.
# Usage : restaurer_verifier.sh <AAAA-MM-JJ.sql.gz> <AAAA-MM-JJ.comptes.txt>
# Environnement : CIBLE_URL (connexion à la base vide, super-utilisateur), PGBIN (dossier des binaires psql 17).
# Sortie : uniquement des nombres, des codes d'erreur (SQLSTATE) et des noms de tables ; jamais de contenu ni de
# message d'erreur (un message peut citer une valeur). Code 0 seulement si tout est identique.
set -uo pipefail
set +x

DUMP="${1:?dump manquant}"
ATTENDU="${2:?fichier des comptes manquant}"
: "${CIBLE_URL:?CIBLE_URL manquant}"
PGBIN="${PGBIN:-/usr/lib/postgresql/17/bin}"
ICI="$(cd "$(dirname "$0")" && pwd)"
PSQL=("$PGBIN/psql" -X -q "$CIBLE_URL")
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

echecs() { echo "ECHEC de la restauration de contrôle : $*"; exit 1; }

[ -s "$DUMP" ] || echecs "le fichier de sauvegarde est absent ou vide."
gzip -t "$DUMP" 2>/dev/null || echecs "le fichier de sauvegarde est corrompu (gzip)."
[ -s "$ATTENDU" ] || echecs "les comptes relevés à la sauvegarde sont absents."

"${PSQL[@]}" -v ON_ERROR_STOP=1 -f "$ICI/roles_supabase.sql" >/dev/null 2>"$TMP/roles.err" \
  || echecs "création des rôles Supabase impossible."

# Restauration : on ne s'arrête pas à la première erreur, on les relève toutes puis on les compare à la liste des
# erreurs bénignes ci-dessous. Toute autre erreur fait échouer la vérification.
# VERBOSITY=verbose : chaque ligne d'erreur porte son code SQLSTATE (« ERROR:  42P06: message »).
gzip -dc "$DUMP" | "${PSQL[@]}" -v ON_ERROR_STOP=0 -v VERBOSITY=verbose -f - >/dev/null 2>"$TMP/restauration.err"

# Erreurs tolérées, une expression exacte par ligne (code SQLSTATE et message PostgreSQL complets, ancrés début et fin) :
#   - le schéma « public » existe déjà dans toute base vierge ; la sauvegarde peut redemander sa création.
# Rien d'autre n'est toléré. Si la première exécution réelle en révèle une autre, la reproduire en local (le journal
# public n'en montre que le code), vérifier qu'elle est sans conséquence, puis l'ajouter ICI avec son message exact
# et la raison.
TOLEREES=(
  '^ERROR:  42P06: schema "public" already exists$'
)

# Seules les lignes « ERROR: » sont examinées, et seul leur code SQLSTATE est affiché : le message peut citer une
# valeur (« invalid input syntax …: "valeur" », ou une ligne de données lue comme du SQL après un COPY refusé :
# « syntax error at or near "valeur" »). DETAIL/CONTEXT/LINE/QUERY ne sont jamais affichées. Le préfixe
# « psql:<fichier>:<ligne>: » est retiré avant comparaison.
grep -E '^(psql:[^ ]*: )?ERROR:' "$TMP/restauration.err" | sed -E 's/^psql:[^ ]*: //' | sort -u > "$TMP/erreurs.txt" || true
: > "$TMP/inattendues.txt"
while IFS= read -r ligne; do
  ok=0
  for motif in "${TOLEREES[@]}"; do
    if [[ "$ligne" =~ $motif ]]; then ok=1; break; fi
  done
  [ "$ok" = 1 ] || printf '%s\n' "$ligne" >> "$TMP/inattendues.txt"
done < "$TMP/erreurs.txt"
if [ -s "$TMP/inattendues.txt" ]; then
  echo "Erreurs inattendues pendant la restauration ($(wc -l < "$TMP/inattendues.txt") messages distincts) ; codes SQLSTATE seulement (messages masqués : ils peuvent citer des valeurs) :"
  sed -E 's/^ERROR:  ([0-9A-Z]{5}): .*$/\1/; t; s/.*/code inconnu/' "$TMP/inattendues.txt" | sort | uniq -c \
    | awk '{ n = $1; $1 = ""; sub(/^ /, ""); print "  " n " × " $0 }'
  echecs "restauration incomplète."
fi
# Une erreur fatale sans ligne « ERROR: » (connexion perdue, etc.) ne doit pas passer inaperçue.
if grep -q -E '^(psql:[^ ]*: )?(FATAL|PANIC):' "$TMP/restauration.err" || grep -q -E '^psql: error' "$TMP/restauration.err"; then
  echecs "psql s'est interrompu pendant la restauration."
fi

"${PSQL[@]}" -At -v ON_ERROR_STOP=1 -f "$ICI/comptes.sql" > "$TMP/apres.txt" 2>/dev/null \
  || echecs "impossible de compter les lignes de la base restaurée."
grep -q '^auth\.users=' "$TMP/apres.txt" || echecs "la table des comptes (auth.users) est absente de la base restaurée."

if ! diff "$ATTENDU" "$TMP/apres.txt" > "$TMP/diff.txt"; then
  echo "Les comptes de la base restaurée diffèrent de ceux relevés à la sauvegarde (attendu < > restauré) :"
  head -n 40 "$TMP/diff.txt"
  echecs "comptes différents."
fi

tables="$(wc -l < "$TMP/apres.txt" | tr -d ' ')"
total="$(awk -F= '{s+=$2} END {print s+0}' "$TMP/apres.txt")"
echo "Restauration de contrôle réussie : $tables tables (dont auth.users), $total lignes au total, comptes identiques à la sauvegarde."
