import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import photos as p  # noqa: E402

F1 = "11111111-1111-1111-1111-111111111111"
F2 = "22222222-2222-2222-2222-222222222222"
P1 = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa"
P2 = "bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb"


def obj(chemin):
    return {"name": chemin}


class ATelecharger(unittest.TestCase):
    def test_photo_deja_presente_pas_retelechargee(self):
        distants = [obj(f"fiches/{F1}/{P1}.jpg")]
        self.assertEqual(p.a_telecharger(distants, {f"fiches/{F1}/{P1}.jpg"}), [])

    def test_photo_absente_est_telechargee(self):
        distants = [obj(f"fiches/{F1}/{P1}.jpg"), obj(f"fiches/{F1}/{P2}.png")]
        locaux = {f"fiches/{F1}/{P1}.jpg"}
        self.assertEqual(p.a_telecharger(distants, locaux), [f"fiches/{F1}/{P2}.png"])

    def test_objet_hors_prefixe_fiches_ignore(self):
        distants = [obj(f"autre/{F1}/{P1}.jpg"), obj(f"{F1}/{P1}.jpg"), obj(f"fiches/{F1}/{P1}.jpg")]
        self.assertEqual(p.a_telecharger(distants, set()), [f"fiches/{F1}/{P1}.jpg"])

    def test_chemins_dangereux_ou_parasites_ignores(self):
        distants = [
            obj("fiches/../../etc/passwd"),
            obj(f"fiches/{F1}/../{P1}.jpg"),
            obj(f"/fiches/{F1}/{P1}.jpg"),
            obj(f"fiches/{F1}/.emptyFolderPlaceholder"),
            obj(f"fiches/{P1}.jpg"),
            obj(f"fiches/{F1}/sous/{P1}.jpg"),
            {"id": "x"},
        ]
        self.assertEqual(p.a_telecharger(distants, set()), [])

    def test_doublons_retires_et_resultat_trie(self):
        distants = [obj(f"fiches/{F2}/{P1}.jpg"), obj(f"fiches/{F1}/{P2}.jpg"), obj(f"fiches/{F2}/{P1}.jpg")]
        self.assertEqual(
            p.a_telecharger(distants, set()),
            [f"fiches/{F1}/{P2}.jpg", f"fiches/{F2}/{P1}.jpg"],
        )


class Parcourir(unittest.TestCase):
    def test_pagination_jusqu_a_page_courte(self):
        donnees = [{"name": f"n{i}"} for i in range(5)]
        appels = []

        def lister_page(prefixe, limite, decalage):
            appels.append((prefixe, limite, decalage))
            return donnees[decalage:decalage + limite]

        self.assertEqual(p.parcourir(lister_page, "fiches", taille=2), donnees)
        self.assertEqual(appels, [("fiches", 2, 0), ("fiches", 2, 2), ("fiches", 2, 4)])

    def test_page_pleine_puis_vide(self):
        donnees = [{"name": "a"}, {"name": "b"}]

        def lister_page(prefixe, limite, decalage):
            return donnees[decalage:decalage + limite]

        self.assertEqual(p.parcourir(lister_page, "fiches", taille=2), donnees)


class ListerFichiers(unittest.TestCase):
    def test_parcourt_fiches_puis_chaque_dossier(self):
        arbre = {
            "fiches": [{"name": F1, "id": None}, {"name": F2, "id": None}],
            f"fiches/{F1}": [{"name": f"{P1}.jpg", "id": "x1"}],
            f"fiches/{F2}": [{"name": f"{P1}.jpg", "id": "x2"}, {"name": f"{P2}.png", "id": "x3"}],
            "interventions": [{"name": F1, "id": None}],
            f"interventions/{F1}": [{"name": f"{P2}.jpg", "id": "x4"}],
        }

        def lister_page(prefixe, limite, decalage):
            return arbre[prefixe][decalage:decalage + limite]

        noms = [o["name"] for o in p.lister_fichiers(lister_page, taille=2)]
        self.assertEqual(noms, [
            f"fiches/{F1}/{P1}.jpg",
            f"fiches/{F2}/{P1}.jpg",
            f"fiches/{F2}/{P2}.png",
            f"interventions/{F1}/{P2}.jpg",
        ])
        self.assertEqual(p.a_telecharger([{"name": noms[-1]}], []), [noms[-1]])


class FichiersLocaux(unittest.TestCase):
    def test_liste_relative_a_la_racine_des_photos(self):
        with tempfile.TemporaryDirectory() as d:
            os.makedirs(os.path.join(d, "fiches", F1))
            for nom in (f"{P1}.jpg", f"{P2}.jpg.part"):
                open(os.path.join(d, "fiches", F1, nom), "wb").close()
            self.assertEqual(p.fichiers_locaux(d), {f"fiches/{F1}/{P1}.jpg"})

    def test_dossier_absent(self):
        self.assertEqual(p.fichiers_locaux("/chemin/qui/n/existe/pas"), set())


class Entree(unittest.TestCase):
    def _env(self, cle, url="https://exemple.invalid\n"):
        ancien = dict(os.environ)
        os.environ["SUPABASE_SERVICE_ROLE_KEY"] = cle
        os.environ["SUPABASE_URL"] = url
        self.addCleanup(lambda: (os.environ.clear(), os.environ.update(ancien)))

    def test_secrets_nettoyes_et_aucune_exception(self):
        vus = {}

        def faux_lister_page(base_url, cle):
            vus["cle"], vus["url"] = cle, base_url
            return lambda prefixe, limite, decalage: []

        self._env("cle-secrete\n")
        original = p._lister_page_http
        p._lister_page_http = faux_lister_page
        self.addCleanup(setattr, p, "_lister_page_http", original)
        with tempfile.TemporaryDirectory() as d:
            self.assertEqual(p.main(["photos.py", d]), 0)
        self.assertEqual(vus, {"cle": "cle-secrete", "url": "https://exemple.invalid"})

    def test_exception_inattendue_message_generique_seulement(self):
        import contextlib
        import io

        def explose(base_url, cle):
            raise ValueError("Invalid header value b'cle-secrete\\n'")

        self._env("cle-secrete")
        original = p._lister_page_http
        p._lister_page_http = explose
        self.addCleanup(setattr, p, "_lister_page_http", original)
        sortie, erreur = io.StringIO(), io.StringIO()
        with tempfile.TemporaryDirectory() as d, contextlib.redirect_stdout(sortie), contextlib.redirect_stderr(erreur):
            code = p.main(["photos.py", d])
        self.assertEqual(code, 1)
        self.assertNotIn("cle-secrete", sortie.getvalue() + erreur.getvalue())
        self.assertNotIn("Traceback", sortie.getvalue() + erreur.getvalue())
        self.assertIn("ECHEC", sortie.getvalue())


if __name__ == "__main__":
    unittest.main()
