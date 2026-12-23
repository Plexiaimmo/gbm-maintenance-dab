"""Création d'un DAB dans une agence qui en a déjà dans la liste, pas encore relevés : l'application les propose d'abord,
« Créer » n'est possible qu'après « Aucun de ceux-là ». Supabase simulé. Usage : python3 nouveau_existant.py URL DOSSIER"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright
import parcours_commun as c

OUT = Path(sys.argv[2]); OUT.mkdir(exist_ok=True)
c.DATA["banques"] = [{"id": "b1", "code": "BGFI", "nom": "BGFI Bank"}]
c.DATA["sites"] = [{"id": "s1", "banque_id": "b1", "nom": "Proxima", "ville": "Brazzaville", "lat": None, "lng": None}]
c.DATA["dab"] = [
    {"id": "d1", "code": "TEST-BZV-01", "site_id": "s1", "marque": "Wincor Nixdorf", "modele": "ProCash", "numero_serie": None, "ville": "Brazzaville", "origine": "reference"},
    {"id": "d2", "code": "GAB N1_AGCO_BRZ", "site_id": "s1", "marque": "Wincor Nixdorf", "modele": "ProCash", "numero_serie": None, "ville": "Brazzaville", "origine": "reference"},
]
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 800, "height": 1280}, geolocation={"latitude": -4.27, "longitude": 15.28},
                        permissions=["geolocation"], locale="fr-FR", has_touch=True)
    ctx.route("**/*supabase.co/**", c.route)
    pg = ctx.new_page(); err = []; pg.on("pageerror", lambda e: err.append(str(e)))
    pg.goto(sys.argv[1]); pg.fill("input[type=email]", "t@test"); pg.fill("input[type=password]", "x"); pg.click("button.principal")
    pg.wait_for_selector("text=TEST-BZV-01")
    # le DAB TEST-BZV-01 est relevé (fiche commencée), GAB N1_AGCO_BRZ ne l'est pas
    pg.click("text=TEST-BZV-01"); pg.click("button:has-text('Je suis arrivé')"); pg.wait_for_selector("text=Arrivée enregistrée")
    pg.click("[aria-label='Retour à la liste']"); pg.wait_for_selector("button.bouton-nouveau")
    pg.click("button.bouton-nouveau"); pg.wait_for_selector("h1:has-text('Nouveau DAB')")
    pg.click("button.pastille-choix:has-text('BGFI')"); pg.click("button.pastille-choix:has-text('Proxima')")
    pg.wait_for_selector(".dab-existants")
    propose = pg.locator(".dab-existants .pastilles button").all_inner_texts()
    bloque = pg.is_disabled("button:has-text('Créer et commencer')")
    print("DAB proposés :", propose, "| création bloquée :", bloque)
    pg.screenshot(path=OUT / "nouveau-existants.png", full_page=True)
    pg.click("button:has-text('Aucun de ceux-là')")
    debloque = not pg.is_disabled("button:has-text('Créer et commencer')")
    print("création possible après « Aucun de ceux-là » :", debloque)
    pg.click("button:has-text('Aucun de ceux-là')")  # on revient en arrière et on choisit le DAB de la liste
    pg.click(".dab-existants .pastilles button:has-text('GAB N1_AGCO_BRZ')")
    pg.wait_for_selector("button:has-text('Je suis arrivé')")
    titre = pg.inner_text("body")
    ouvert = "GAB N1_AGCO_BRZ" in titre
    print("arrivée sur le DAB existant :", ouvert)
    print("erreurs JS :", err); b.close()
    assert propose == ["GAB N1_AGCO_BRZ"] and bloque and debloque and ouvert and not err, "KO"
    print("OK")
