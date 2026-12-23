#!/usr/bin/env bash
# Pile d'essai complète, jetable et locale : Postgres, GoTrue (connexion), PostgREST (API), passerelle. Aucune donnée réelle.
# Usage : bash essais/pile.sh demarrer | arreter     (binaires dans $PILE, voir essais/LISEZMOI.md)
set -eu
ICI="$(cd "$(dirname "$0")" && pwd)"; DEPOT="$(dirname "$ICI")"; PILE="${PILE:-/opt/pile}"; D=/tmp/gbm-pile; PGBIN="${PGBIN:-/usr/lib/postgresql/16/bin}"; PG=54410
arreter() { for f in "$D"/*.pid; do [ -f "$f" ] && { P="$(cat "$f")"; kill -9 "$P" 2>/dev/null || true; while kill -0 "$P" 2>/dev/null; do sleep .1; done; }; done; [ -d "$D/data" ] && runuser -u postgres -- "$PGBIN/pg_ctl" -D "$D/data" -m immediate stop >/dev/null 2>&1 || true; rm -rf "$D"; }
[ "${1:-demarrer}" = arreter ] && { arreter; exit 0; }
arreter; mkdir -p "$D/fichiers"; chmod 755 "$D"; chown -R postgres "$D"
SECRET="secret-d-essai-local-uniquement-0123456789"
jeton() { node -e 'const c=require("crypto"),b=x=>Buffer.from(JSON.stringify(x)).toString("base64url");const p=b({alg:"HS256",typ:"JWT"})+"."+b({role:process.argv[1],iss:"essai",exp:4102444800});console.log(p+"."+c.createHmac("sha256",process.argv[2]).update(p).digest("base64url"))' "$1" "$SECRET"; }
ANON=$(jeton anon); SERVICE=$(jeton service_role)
runuser -u postgres -- "$PGBIN/initdb" -D "$D/data" -U postgres --auth=trust -E UTF8 --locale=C >/dev/null
runuser -u postgres -- "$PGBIN/pg_ctl" -D "$D/data" -w -l "$D/pg.log" -o "-p $PG -k $D -c listen_addresses=127.0.0.1" start >/dev/null
sql() { PGOPTIONS="-c client_min_messages=warning" "$PGBIN/psql" -h 127.0.0.1 -p $PG -U postgres -d postgres -X -q -v ON_ERROR_STOP=1 "$@"; }
sql -c "create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls; create role authenticator login noinherit; grant anon, authenticated, service_role to authenticator; create role supabase_auth_admin login createrole; create schema auth authorization supabase_auth_admin; grant all on database postgres to supabase_auth_admin; alter role supabase_auth_admin set search_path = auth;"
export GOTRUE_DB_DRIVER=postgres DATABASE_URL="postgres://supabase_auth_admin@127.0.0.1:$PG/postgres?sslmode=disable" GOTRUE_SITE_URL=http://localhost API_EXTERNAL_URL=http://localhost GOTRUE_API_HOST=127.0.0.1 PORT=54411 GOTRUE_JWT_SECRET="$SECRET" GOTRUE_JWT_EXP=3600 GOTRUE_JWT_AUD=authenticated GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated GOTRUE_JWT_ADMIN_ROLES=service_role GOTRUE_DISABLE_SIGNUP=true GOTRUE_EXTERNAL_EMAIL_ENABLED=true GOTRUE_MAILER_AUTOCONFIRM=true GOTRUE_LOG_LEVEL=warn GOTRUE_RATE_LIMIT_EMAIL_SENT=1000
(cd "$PILE" && ./auth migrate >"$D/auth.log" 2>&1)
# Partie du socle qui n'est pas créée par GoTrue
{ echo "create or replace function auth.jwt() returns jsonb language sql stable as \$\$ select coalesce(nullif(current_setting('request.jwt.claims', true), ''), '{}')::jsonb \$\$;"; echo "create or replace function auth.uid() returns uuid language sql stable as \$\$ select nullif(auth.jwt() ->> 'sub', '')::uuid \$\$;"; sed -n '/^create schema storage/,$p' "$DEPOT/supabase/tests/local/socle_supabase.sql"; echo "alter table storage.objects add unique (bucket_id, name);"; } | sql -f - >/dev/null
for m in $(ls "$DEPOT"/supabase/migrations/*.sql | sort); do sql -1 -f "$m" >/dev/null || { echo "ECHEC $m"; exit 1; }; done
cd "$PILE"; setsid ./auth serve >>"$D/auth.log" 2>&1 & echo $! >"$D/auth.pid"; cd "$DEPOT"
PGRST_DB_URI="postgres://authenticator@127.0.0.1:$PG/postgres" PGRST_DB_SCHEMAS=public,storage PGRST_DB_ANON_ROLE=anon PGRST_JWT_SECRET="$SECRET" PGRST_SERVER_PORT=54412 PGRST_SERVER_HOST=127.0.0.1 PGRST_DB_MAX_ROWS=1000 setsid "$PILE/postgrest" >"$D/rest.log" 2>&1 & echo $! >"$D/rest.pid"
PORT=54400 AUTH=http://127.0.0.1:54411 REST=http://127.0.0.1:54412 ANON=$ANON SERVICE=$SERVICE DEPOT=$DEPOT FICHIERS=$D/fichiers setsid node "$ICI/passerelle.mjs" >"$D/passerelle.log" 2>&1 & echo $! >"$D/passerelle.pid"
printf 'ANON=%s\nSERVICE=%s\nURL=http://127.0.0.1:54400\n' "$ANON" "$SERVICE" >"$D/cles.env"
for i in $(seq 1 40); do curl -sf -o /dev/null http://127.0.0.1:54400/auth/v1/health && curl -sf -o /dev/null -H "authorization: Bearer $ANON" http://127.0.0.1:54400/rest/v1/ && { echo "pile prête"; exit 0; }; sleep .5; done
echo "ECHEC démarrage"; tail -5 "$D"/*.log; exit 1
