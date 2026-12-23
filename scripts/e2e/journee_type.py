"""Visite réaliste complète au format tablette : un défaut au préventif avec photo, un module usé avec pièce,
système complet, clôture signée, fiche terminée. Compte les gestes et vérifie qu'aucune étape ne bloque.
Usage : python3 journee_type.py URL DOSSIER"""
import os, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
import parcours_commun as c

OUT = Path(sys.argv[2]); OUT.mkdir(exist_ok=True)
PHOTO = str(Path(__file__).with_name("photo_test.jpg"))
gestes = {"touches": 0, "photos": 0, "saisies": 0}

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 800, "height": 1280}, geolocation={"latitude": -4.2635, "longitude": 15.243},
                        permissions=["geolocation"], locale="fr-FR", has_touch=True)
    ctx.route("**/*supabase.co/**", c.route)
    if os.environ.get("GPS_ABSENT"):  # arrivée sans position : la recherche continue ; à la clôture, une seule recherche à la fois
        ctx.add_init_script("(()=>{const a=new Set();window.__double=0;window.__cloture=0;let n=0;Object.defineProperty(navigator,'geolocation',{get:()=>({getCurrentPosition:(o,k)=>{if(++n===1)return k({code:2});window.__cloture++;if(a.size)window.__double++;k({code:2})},watchPosition:()=>{const i=Math.random();a.add(i);return i},clearWatch:(i)=>a.delete(i)})})})()")
    pg = ctx.new_page(); err = []; pg.on("pageerror", lambda e: err.append(str(e)))

    def toucher(sel):
        pg.locator(sel).first.click(); gestes["touches"] += 1; pg.wait_for_timeout(120)
    def photo(texte):
        pg.locator(f".tuile-photo:has(.tuile-texte:has-text(\"{texte}\")) input[type=file]").first.set_input_files(PHOTO)
        gestes["photos"] += 1; pg.wait_for_timeout(500)
    def saisir(sel, val):
        pg.locator(sel).first.fill(val); gestes["saisies"] += 1; pg.wait_for_timeout(150)

    c.connexion_et_arrivee(pg, sys.argv[1])
    # 1. Identification
    photo("Photographier la plaque")
    toucher("button.segment:has-text('Oui, tout est juste')")
    pg.screenshot(path=OUT / "1-identification.png", full_page=True)
    # 2. Préventif : un défaut (ventilateurs) avec photo et commentaire, le reste OK, photo du photosensor
    toucher(".rail >> text=Préventif")
    toucher("#item-CHK-P102 .rep.nok")
    toucher("#item-CHK-P102 button.pastille-choix:has-text('Ne fonctionne pas')")
    pg.locator("#item-CHK-P102 input[type=file]").first.set_input_files(PHOTO); gestes["photos"] += 1; pg.wait_for_timeout(400)
    while pg.query_selector("button.tout-ok"):
        toucher("button.tout-ok")
    pg.locator("#item-CHK-P111 input[type=file]").first.set_input_files(PHOTO); gestes["photos"] += 1; pg.wait_for_timeout(400)
    pg.screenshot(path=OUT / "2-preventif.png", full_page=True)
    # 3. Mécanique : distributeur usé (courroie), le reste bon
    toucher(".rail >> text=Mécanique")
    toucher("[id='module-Distributeur'] >> text=Usé")
    pg.screenshot(path=OUT / "3a-mecanique-use.png", full_page=True)
    print("après « Usé » :", pg.locator("[id='module-Distributeur']").inner_text()[:300].replace("\n", " | "))
    note = pg.locator("[id='module-Distributeur'] button.pastille-choix").first
    if note.count(): toucher("[id='module-Distributeur'] button.pastille-choix")
    pg.locator("[id='module-Distributeur'] input[type=file]").first.set_input_files(PHOTO); gestes["photos"] += 1; pg.wait_for_timeout(400)
    saisir("[id='module-Distributeur'] input[type=search]", "courroie")
    pg.wait_for_timeout(300)
    if pg.locator("[id='module-Distributeur'] .propositions button").count(): toucher("[id='module-Distributeur'] .propositions button")
    toucher("[id='module-Distributeur'] button.ajouter")
    toucher("button.tout-ok")
    pg.screenshot(path=OUT / "3-mecanique.png", full_page=True)
    # 4. Système
    toucher(".rail >> text=Système")
    toucher("button.pastille-choix:has-text('Windows 10 IoT LTSC')")
    toucher("button.pastille-choix:has-text('ProTopas')")
    saisir("label:has-text('Version du logiciel') input, .champ:has-text('Version du logiciel') input", "5.2")
    toucher("[role=radiogroup][aria-label^='Date et heure'] >> text=Oui")
    saisir(".champ:has-text('Espace disque') input", "40")
    photo("journal d'erreurs")
    toucher("button:has-text('Tous OK')")
    for i in range(3): pg.locator("button.segment:has-text('Licence active')").nth(i).click(); gestes["touches"] += 1; pg.wait_for_timeout(120)
    toucher("button.segment:has-text('Sauvegardée')")
    toucher("[role=radiogroup][aria-label^='Kit de protection'] >> text=Non")
    toucher("button.segment:has-text('Fonctionne')")
    pg.screenshot(path=OUT / "4-systeme.png", full_page=True)
    # 5. Clôture
    toucher(".rail >> text=Clôture")
    photo("ticket test")
    saisir(".champ:has-text('Nom du gestionnaire') input", "M. Mabiala")
    box = pg.locator("canvas.toile-signature").bounding_box()
    pg.mouse.move(box["x"] + 40, box["y"] + 60); pg.mouse.down(); pg.mouse.move(box["x"] + 200, box["y"] + 120, steps=8); pg.mouse.up()
    toucher("button:has-text('Valider la signature')")
    pg.screenshot(path=OUT / "5-cloture.png", full_page=True)
    restant = pg.inner_text(".pouce-terminer")
    print("bouton terminer :", restant.replace("\n", " "))
    toucher(".pouce-terminer"); pg.wait_for_timeout(1200)
    pg.screenshot(path=OUT / "6-apres-terminer.png")
    fini = pg.query_selector(".tournee") is not None
    manques = pg.locator(".manques li").all_inner_texts() if pg.query_selector(".manques") else []
    print("retour à la liste :", fini, "| manques :", manques)
    print("gestes :", gestes, "| erreurs JS :", err)
    if os.environ.get("GPS_ABSENT"):
        r = pg.evaluate("[window.__cloture, window.__double]"); print("recherches à la clôture, dont simultanées :", r); assert r[0] >= 1 and r[1] == 0
    b.close()
    assert fini and not err, "KO"
    print("OK")
