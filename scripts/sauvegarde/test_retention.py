import os
import sys
import tempfile
import unittest
from datetime import date

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import retention as r  # noqa: E402

AUJ = date(2026, 12, 10)


class ASupprimer(unittest.TestCase):
    def test_garde_30_jours_et_supprime_au_dela(self):
        noms = ["2026-11-10.sql.gz", "2026-11-09.sql.gz", "2026-12-10.sql.gz"]
        # 2026-11-10 = exactement 30 jours : conservé ; 2026-11-09 = 31 jours : supprimé
        self.assertEqual(r.a_supprimer(noms, AUJ, 30), ["2026-11-09.sql.gz"])

    def test_comptes_suivent_la_meme_regle(self):
        noms = ["2026-11-09.comptes.txt", "2026-11-10.comptes.txt"]
        self.assertEqual(r.a_supprimer(noms, AUJ, 30), ["2026-11-09.comptes.txt"])

    def test_fichiers_inconnus_jamais_touches(self):
        noms = ["README.md", "2026-13-45.sql.gz", "notes.sql.gz", ".gitkeep", "2020-01-01.autre"]
        self.assertEqual(r.a_supprimer(noms, AUJ, 30), [])

    def test_jamais_la_derniere_sauvegarde(self):
        # Si les sauvegardes s'arrêtaient, la plus récente reste même au-delà de 30 jours.
        noms = ["2026-01-01.sql.gz", "2026-01-01.comptes.txt", "2025-12-31.sql.gz", "2025-12-31.comptes.txt"]
        self.assertEqual(
            r.a_supprimer(noms, AUJ, 30),
            ["2025-12-31.comptes.txt", "2025-12-31.sql.gz"],
        )

    def test_minimum_30_jours_impose(self):
        with self.assertRaises(ValueError):
            r.a_supprimer(["2020-01-01.sql.gz"], AUJ, 29)

    def test_appliquer_supprime_sur_disque(self):
        with tempfile.TemporaryDirectory() as d:
            for n in ("2026-01-01.sql.gz", "2026-12-09.sql.gz", "README.md"):
                open(os.path.join(d, n), "wb").close()
            self.assertEqual(r.appliquer(d, AUJ, 30), 1)
            self.assertEqual(sorted(os.listdir(d)), ["2026-12-09.sql.gz", "README.md"])


if __name__ == "__main__":
    unittest.main()
