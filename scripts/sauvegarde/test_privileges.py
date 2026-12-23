import os
import sys
import unittest

ICI = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, ICI)
import generer_privileges as g  # noqa: E402

DEPOT = os.path.dirname(os.path.dirname(ICI))
MIGRATIONS = os.path.join(DEPOT, "supabase", "migrations")
FICHIER = os.path.join(ICI, "privileges.sql")


class Extraction(unittest.TestCase):
    def test_instruction_sur_plusieurs_lignes_normalisee(self):
        sql = "-- revoke ignoré\nREVOKE  EXECUTE\n  ON function f(uuid)\n  FROM public,\n anon;\nselect 1;\n"
        self.assertEqual(g.extraire(sql), ["revoke execute on function f(uuid) from public, anon;"])

    def test_derniere_occurrence_gardee(self):
        sql = "revoke a;\ngrant b;\nrevoke a;\ngrant b;\ngrant c;"
        self.assertEqual(g.dedoublonner(g.extraire(sql)), ["revoke a;", "grant b;", "grant c;"])

    def test_mot_grant_hors_instruction_detecte(self):
        with self.assertRaises(ValueError):
            g.extraire("do $$ begin execute 'grant all on t to x'; end $$;")


class Derive(unittest.TestCase):
    def test_privileges_sql_correspond_aux_migrations(self):
        attendu = g.generer(MIGRATIONS)
        with open(FICHIER, encoding="utf-8") as f:
            reel = f.read()
        self.assertEqual(
            reel, attendu,
            "scripts/sauvegarde/privileges.sql n'est plus à jour : "
            "relancer `python3 scripts/sauvegarde/generer_privileges.py` et committer le résultat.")

    def test_toutes_les_instructions_des_migrations_sont_couvertes(self):
        with open(FICHIER, encoding="utf-8") as f:
            couvertes = {l.strip() for l in f if l.strip() and not l.startswith("--")}
        for nom in sorted(os.listdir(MIGRATIONS)):
            if nom.endswith(".sql"):
                with open(os.path.join(MIGRATIONS, nom), encoding="utf-8") as f:
                    for instr in g.extraire(f.read()):
                        self.assertIn(instr, couvertes, f"{nom} : {instr}")


if __name__ == "__main__":
    unittest.main()
