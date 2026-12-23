"""restaurer_verifier.sh n'affiche jamais de valeur : seulement des codes SQLSTATE, des nombres et des noms de tables.

Un faux psql (dans un PGBIN temporaire) rejoue des messages d'erreur PostgreSQL qui citent des valeurs, comme ceux
d'une vraie restauration ratée (« invalid input syntax …: "valeur" », ou une ligne de données lue comme du SQL
après un COPY refusé : « syntax error at or near "valeur" »).
"""
import gzip
import os
import subprocess
import tempfile
import unittest

ICI = os.path.dirname(os.path.abspath(__file__))
SCRIPT = os.path.join(ICI, "restaurer_verifier.sh")

FAUX_PSQL = """#!/usr/bin/env bash
for a in "$@"; do
  case "$a" in
    *roles_supabase.sql) exit 0 ;;
    *comptes.sql) cat "$FAUX_COMPTES"; exit 0 ;;
  esac
done
cat > /dev/null            # restauration : lit la sauvegarde
cat "$FAUX_ERREURS" >&2    # et rejoue les messages prévus
exit 0
"""

COMPTES = "auth.users=2\npublic.fiches=8\n"


class SansValeurs(unittest.TestCase):
    def lancer(self, erreurs, comptes_restaures=COMPTES):
        with tempfile.TemporaryDirectory() as d:
            psql = os.path.join(d, "psql")
            with open(psql, "w") as f:
                f.write(FAUX_PSQL)
            os.chmod(psql, 0o755)
            dump = os.path.join(d, "2026-12-10.sql.gz")
            with gzip.open(dump, "wt") as f:
                f.write("-- sauvegarde factice\n")
            attendu = os.path.join(d, "2026-12-10.comptes.txt")
            with open(attendu, "w") as f:
                f.write(COMPTES)
            faux_erreurs = os.path.join(d, "erreurs.txt")
            with open(faux_erreurs, "w") as f:
                f.write(erreurs)
            faux_comptes = os.path.join(d, "comptes.txt")
            with open(faux_comptes, "w") as f:
                f.write(comptes_restaures)
            env = dict(os.environ, PGBIN=d, CIBLE_URL="postgresql://localhost/restauration",
                       FAUX_ERREURS=faux_erreurs, FAUX_COMPTES=faux_comptes)
            r = subprocess.run(["bash", SCRIPT, dump, attendu], env=env, capture_output=True, text=True, timeout=60)
            return r.returncode, r.stdout + r.stderr

    def test_erreurs_inattendues_codes_seulement(self):
        code, sortie = self.lancer(
            'psql:<stdin>:1: ERROR:  42P06: schema "public" already exists\n'
            "LOCATION:  NamespaceCreate, pg_namespace.c:62\n"
            'psql:<stdin>:20: ERROR:  22P02: invalid input syntax for type integer: "VALEUR-SECRETE-1"\n'
            "LINE 1: select 'VALEUR-SECRETE-1'::int;\n"
            'psql:<stdin>:30: ERROR:  42601: syntax error at or near "VALEUR-SECRETE-2"\n'
            'psql:<stdin>:31: ERROR:  42601: syntax error at or near "VALEUR-SECRETE-3"\n'
            "DETAIL:  Key (email)=(VALEUR-SECRETE-4) already exists.\n"
            'psql:<stdin>:40: ERROR:  message sans code: "VALEUR-SECRETE-5"\n')
        self.assertEqual(code, 1, sortie)
        self.assertNotIn("VALEUR-SECRETE", sortie)
        self.assertIn("22P02", sortie)
        self.assertIn("42601", sortie)
        self.assertIn("2 × 42601", sortie)
        self.assertIn("code inconnu", sortie)
        self.assertNotIn("42P06", sortie)  # tolérée
        self.assertIn("restauration incomplète", sortie)

    def test_seule_erreur_toleree_reussite(self):
        code, sortie = self.lancer('psql:<stdin>:1: ERROR:  42P06: schema "public" already exists\n')
        self.assertEqual(code, 0, sortie)
        self.assertIn("Restauration de contrôle réussie : 2 tables", sortie)

    def test_meme_code_autre_message_non_tolere(self):
        code, sortie = self.lancer('psql:<stdin>:1: ERROR:  42P06: schema "auth" already exists\n')
        self.assertEqual(code, 1, sortie)
        self.assertIn("42P06", sortie)


if __name__ == "__main__":
    unittest.main()
