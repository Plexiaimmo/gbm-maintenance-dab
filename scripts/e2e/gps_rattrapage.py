"""Arrivée en agence sans GPS (position indisponible), puis position obtenue pendant la visite :
la fiche est complétée et envoyée avec la position et son heure. Supabase simulé. Usage : python3 gps_rattrapage.py URL"""
import sys, json
from playwright.sync_api import sync_playwright
import parcours_commun as c

FAUX_GPS = """
(() => {
  const ok = (cb) => cb({ coords: { latitude: -4.2551, longitude: 15.2744, accuracy: 30 }, timestamp: Date.now() });
  const geo = {
    getCurrentPosition: (_s, err) => setTimeout(() => err({ code: 2, message: 'position unavailable' }), 200),
    watchPosition: (s) => { window.__veille = (window.__veille || 0) + 1; const t = setTimeout(() => ok(s), 2500); return t; },
    clearWatch: (t) => { clearTimeout(t); window.__arrets = (window.__arrets || 0) + 1; },
  };
  Object.defineProperty(navigator, 'geolocation', { get: () => geo });
})();
"""
corps = []
def route(r):
    if "/rest/v1/fiches" in r.request.url and r.request.method in ("POST", "PATCH"):
        corps.append(json.loads(r.request.post_data or "[]"))
    return c.route(r)

with sync_playwright() as p:
    b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
    ctx = b.new_context(viewport={"width": 800, "height": 1280}, locale="fr-FR")
    ctx.add_init_script(FAUX_GPS); ctx.route("**/*supabase.co/**", route)
    pg = ctx.new_page(); err = []; pg.on("pageerror", lambda e: err.append(str(e)))
    c.connexion_et_arrivee(pg, sys.argv[1])
    texte = pg.inner_text(".bandeau-info")
    print("bandeau à l'arrivée :", texte)
    assert "continue de chercher" in texte
    pg.wait_for_selector("text=avec la position GPS", timeout=10000)
    print("bandeau après rattrapage :", pg.inner_text(".bandeau-info"))
    print("veilles GPS lancées / arrêtées :", pg.evaluate("[window.__veille, window.__arrets]"))
    pg.wait_for_timeout(2000); pg.evaluate("window.dispatchEvent(new Event('online'))"); pg.wait_for_timeout(3000)
    envoyee = [f for l in corps for f in (l if isinstance(l, list) else [l]) if f.get("arrivee_lat")]
    print("fiche envoyée avec position :", [(f["arrivee_lat"], f["arrivee_precision"], f["gps_motif"]) for f in envoyee][-1:])
    assert envoyee and envoyee[-1]["gps_motif"] is None and envoyee[-1]["arrivee_gps_at"] > envoyee[-1]["arrivee_at"]
    print("erreurs JS :", err); assert not err
    b.close()
