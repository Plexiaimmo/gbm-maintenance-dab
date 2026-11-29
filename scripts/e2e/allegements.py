"""Fiche d'un DAB sans problème en un minimum de touches : fiche juste, « tout OK » par groupe, « tous en bon état ».
Usage : python3 allegements.py URL DOSSIER"""
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright
import parcours_commun as c

OUT = Path(sys.argv[2]); OUT.mkdir(exist_ok=True)
with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 800, "height": 1280}, geolocation={"latitude": -4.2635, "longitude": 15.243},
                        permissions=["geolocation"], locale="fr-FR", has_touch=True)
    ctx.route("**/*supabase.co/**", c.route)
    pg = ctx.new_page(); err = []; pg.on("pageerror", lambda e: err.append(str(e)))
    c.connexion_et_arrivee(pg, sys.argv[1])
    touches = 0
    pg.click("button.segment:has-text('Oui, tout est juste')"); touches += 1
    pg.screenshot(path=OUT / "1-identification.png", full_page=True)
    pg.click("button.rail-etape:has-text('Préventif')"); pg.wait_for_selector("button.tout-ok")
    pg.screenshot(path=OUT / "2-preventif.png")
    while pg.query_selector("button.tout-ok"):
        pg.locator("button.tout-ok").first.click(); touches += 1; pg.wait_for_timeout(250)
    prev = pg.inner_text("button.rail-etape:has-text('Préventif') .rail-etat")
    restant = [t.strip() for t in pg.locator("article.point:not(.replie) h3").all_inner_texts()]
    print("points du préventif encore ouverts :", restant)
    pg.click("button.rail-etape:has-text('Mécanique')"); pg.wait_for_selector("button.tout-ok")
    pg.screenshot(path=OUT / "3-mecanique.png")
    pg.click("button.tout-ok"); touches += 1; pg.wait_for_timeout(300)
    meca = pg.inner_text("button.rail-etape:has-text('Mécanique') .rail-etat")
    pg.click("button.rail-etape:has-text('Système')"); pg.wait_for_timeout(300)
    pg.screenshot(path=OUT / "4-systeme.png", full_page=True)
    ident = pg.inner_text("button.rail-etape:has-text('Identification') .rail-etat")
    print("Identification :", ident, "| Préventif :", prev, "| Mécanique :", meca, "| touches pour préventif + mécanique + fiche juste :", touches)
    print("erreurs JS :", err); b.close()
    assert (prev == "Fait" or restant == ["Photosensors du module de distribution"]) and meca == "Fait" and not err and touches <= 12, "KO"
    print("OK")
