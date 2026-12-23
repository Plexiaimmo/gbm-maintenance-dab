#!/usr/bin/env bash
# Banc d'essai SQL local : cluster Postgres jetable (/tmp/gbm-pg), socle Supabase, migrations, tests.
# Usage : bash supabase/tests/local/lancer.sh [fichier.sql ...]   (par défaut : tous les [0-9]*.sql sauf 00_jeu.sql)
set -u
ICI="$(cd "$(dirname "$0")" && pwd)"
TESTS="$(dirname "$ICI")"
MIGRATIONS="$(dirname "$(dirname "$TESTS")")/supabase/migrations"
PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"
DIR=/tmp/gbm-pg
PORT=54329
SUP=postgres   # utilisateur système non-root qui possède le cluster

# En root, initdb/postgres refusent de tourner : on délègue à l'utilisateur $SUP.
if [ "$(id -u)" -eq 0 ]; then
  EXEC=(runuser -u "$SUP" --)
else
  EXEC=()
  SUP="$(id -un)"
fi
psql_() { PGOPTIONS="-c client_min_messages=warning" "${EXEC[@]}" "$PGBIN/psql" -h "$DIR" -p "$PORT" -U "$SUP" -X -q -v ON_ERROR_STOP=1 "$@"; }

arreter() { "${EXEC[@]}" "$PGBIN/pg_ctl" -D "$DIR/data" -m immediate stop >/dev/null 2>&1; rm -rf "$DIR"; }
trap arreter EXIT

# L'utilisateur $SUP doit pouvoir lire les migrations et les tests.
for d in "$MIGRATIONS" "$TESTS"; do
  "${EXEC[@]}" test -r "$d" -a -x "$d" || { echo "ECHEC : $d illisible par l'utilisateur $SUP (donner le droit de lecture/traversée)"; exit 1; }
done

rm -rf "$DIR"
mkdir -p "$DIR"
chmod 755 "$DIR"
[ "$(id -u)" -eq 0 ] && chown "$SUP" "$DIR"
"${EXEC[@]}" "$PGBIN/initdb" -D "$DIR/data" -U "$SUP" --auth=trust -E UTF8 --locale=C >/dev/null || { echo "ECHEC initdb"; exit 1; }
"${EXEC[@]}" "$PGBIN/pg_ctl" -D "$DIR/data" -w -l "$DIR/log" \
  -o "-p $PORT -k $DIR -c listen_addresses=''" start >/dev/null || { echo "ECHEC démarrage"; cat "$DIR/log"; exit 1; }
psql_ -d postgres -c "create database gbm" || exit 1

appliquer() { psql_ -d gbm -f "$1" >/dev/null || { echo "ECHEC $(basename "$1")"; exit 1; }; }
appliquer "$ICI/socle_supabase.sql"
for m in $(ls "$MIGRATIONS"/*.sql | sort); do appliquer "$m"; done

if [ $# -gt 0 ]; then fichiers=("$@"); else fichiers=($(cd "$TESTS" && ls [0-9]*.sql | grep -v '^00_jeu\.sql$')); fi
for f in "${fichiers[@]}"; do
  f="$(basename "$f")"
  # psql tourne depuis supabase/tests pour résoudre \i 00_jeu.sql
  if (cd "$TESTS" && psql_ -d gbm -f "$f" >/dev/null); then echo "OK $f"; else echo "ECHEC $f"; exit 1; fi
done
