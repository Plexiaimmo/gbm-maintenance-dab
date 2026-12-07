"""Réseau « connecté mais sans débit » (le serveur ne répond jamais) : l'application s'ouvre quand même
si la tablette connaît déjà l'utilisateur, et la connexion dit la vérité. Usage : python3 reseau_muet.py URL"""
import sys, time
from playwright.sync_api import sync_playwright
import parcours_commun as c

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 800, "height": 1280}, geolocation={"latitude": -4.2635, "longitude": 15.243},
                        permissions=["geolocation"], locale="fr-FR")
    etat = {"muet": False}
    def route(r):
        if etat["muet"]: return  # la requête reste sans réponse
        return c.route(r)
    ctx.route("**/*supabase.co/**", route)
    err = []
    pg = ctx.new_page(); pg.on("pageerror", lambda e: err.append(str(e)))
    pg.goto(sys.argv[1]); pg.fill("input[type=email]", "t@test"); pg.fill("input[type=password]", "x"); pg.click("button.principal")
    pg.wait_for_selector("text=TEST-BZV-01")
    # Cas 1 : jeton expiré, mémorisation absente (vieille tablette), réseau muet → la liste s'affiche vite.
    pg.evaluate("""() => { localStorage.removeItem('utilisateur');
        for (const k of Object.keys(localStorage)) if (k.includes('auth-token')) {
        const s = JSON.parse(localStorage.getItem(k)); s.expires_at = 1; localStorage.setItem(k, JSON.stringify(s)); } }""")
    pg.close(); etat["muet"] = True
    pg2 = ctx.new_page(); pg2.on("pageerror", lambda e: err.append(str(e)))
    t0 = time.time(); pg2.goto(sys.argv[1]); pg2.wait_for_selector("text=TEST-BZV-01", timeout=8000)
    print(f"réseau muet, ouverture : liste visible en {time.time() - t0:.1f} s")
    assert time.time() - t0 < 8
    pg2.close()
    # Cas 2 : tablette vide, réseau muet → écran de connexion, message vrai après le délai.
    ctx2 = b.new_context(viewport={"width": 800, "height": 1280}, locale="fr-FR"); ctx2.route("**/*supabase.co/**", route)
    pg3 = ctx2.new_page(); pg3.goto(sys.argv[1]); pg3.fill("input[type=email]", "t@test"); pg3.fill("input[type=password]", "x"); pg3.click("button.principal")
    pg3.wait_for_selector(".erreur", timeout=40000)
    msg = pg3.inner_text(".erreur"); print("message :", msg)
    assert "ne répond pas" in msg and "incorrect" not in msg.replace("pas en cause", "")
    print("erreurs JS :", err); b.close()
