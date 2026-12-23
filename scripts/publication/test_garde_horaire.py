import os
import sys
import unittest
from datetime import datetime, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import garde_horaire as g  # noqa: E402


def utc(annee, mois, jour, h, m):
    return datetime(annee, mois, jour, h, m, tzinfo=timezone.utc)


class HeureInterdite(unittest.TestCase):
    # Brazzaville = UTC+1 toute l'année.
    def test_0859_permis(self):
        self.assertFalse(g.heure_interdite(utc(2026, 12, 10, 7, 59)))

    def test_0900_interdit(self):
        self.assertTrue(g.heure_interdite(utc(2026, 12, 10, 8, 0)))

    def test_1659_interdit(self):
        self.assertTrue(g.heure_interdite(utc(2026, 12, 10, 15, 59)))

    def test_1700_permis(self):
        self.assertFalse(g.heure_interdite(utc(2026, 12, 10, 16, 0)))

    def test_samedi_0759_utc_permis(self):
        self.assertFalse(g.heure_interdite(utc(2026, 12, 12, 7, 59)))

    def test_samedi_et_dimanche_interdits_en_journee(self):
        self.assertTrue(g.heure_interdite(utc(2026, 12, 12, 10, 0)))
        self.assertTrue(g.heure_interdite(utc(2026, 12, 13, 10, 0)))


class TerrainChange(unittest.TestCase):
    def test_identique(self):
        self.assertFalse(g.terrain_change(b"abc", b"abc"))

    def test_different(self):
        self.assertTrue(g.terrain_change(b"abc", b"abd"))

    def test_en_ligne_absent(self):
        self.assertTrue(g.terrain_change(b"abc", None))


if __name__ == "__main__":
    unittest.main()
