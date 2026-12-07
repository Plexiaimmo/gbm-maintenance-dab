"""Jeu de démonstration réaliste pour juger les écrans administrateur : 3e jour de tournée, mercredi 9 décembre 2026,
14 h 30 à Brazzaville. Fournit route(), HORLOGE et les captures. Usage : python3 admin_demo.py URL DOSSIER"""
import json, re, sys
from pathlib import Path
from playwright.sync_api import sync_playwright
import parcours_commun as c

HORLOGE = "2026-12-09T13:30:00Z"   # 14 h 30 à Brazzaville
PHOTO = Path(__file__).with_name("photo_test.jpg").read_bytes()
BANQUES = [{"id": "bgfi", "code": "BGFI"}, {"id": "bpc", "code": "BPC"}, {"id": "bch", "code": "BCH"}, {"id": "uba", "code": "UBA"}]
REELS = [  # code, banque, agence, ville
    ("AGE NOVA DAB1", "bgfi", "Nova", "Brazzaville"), ("AGE NOVA DAB2", "bgfi", "Nova", "Brazzaville"),
    ("GAB N 2 SIEGE", "bgfi", "Siege", "Brazzaville"), ("GAB N 3 SIEGE", "bgfi", "Siege", "Brazzaville"),
    ("DAB_ZANDO_BRZ", "bgfi", "Zando market", "Brazzaville"), ("GAB ORCA BRAZZAVILLE", "bgfi", "Orca", "Brazzaville"),
    ("ATM BPC WC3 AEROPORT", "bpc", "Aeroport", "Brazzaville"), ("ATM BPC WC26 CHU2", "bpc", "CHU 2", "Brazzaville"),
    ("ATM BPC WC2 KINTELE", "bpc", "Kintele", "Brazzaville"), ("BCH-BZV-SIEGE-1", "bch", "Siège", "Brazzaville"),
    ("BCH-BZV-POTO-POTO-1", "bch", "Poto-poto", "Brazzaville"), ("UBA-BZV-CITY-CENTER-1", "uba", "City center", "Brazzaville"),
    ("UBA-BZV-MOUNGALI-1", "uba", "Moungali", "Brazzaville"), ("HILTON", "bgfi", "Hilton", "Pointe-Noire"),
    ("TOUR MIRROIR1", "bgfi", "Tour miroir", "Pointe-Noire"), ("UBA-PNR-CDG-1", "uba", "CDG", "Pointe-Noire"),
]
DAB, SITES = [], []
for i, (code, b, ag, v) in enumerate(REELS + [(f"GAB_{'PNR' if i % 3 == 0 else 'BZV'}_{i:02d}", BANQUES[i % 4]["id"], f"Agence {i:02d}",
                                               "Pointe-Noire" if i % 3 == 0 else "Brazzaville") for i in range(60)]):
    DAB.append({"id": f"d{i}", "code": code, "site_id": f"s{i}", "marque": "Wincor" if i % 4 else None,
                "modele": "ProCash" if i % 4 else "Marque à vérifier sur place", "numero_serie": "5310011723" if i == 6 else None,
                "ville": v, "origine": "reference", "agence_saisie": None, "code_banque": None})
    SITES.append({"id": f"s{i}", "nom": ag, "banque_id": b, "ville": v, "lat": None, "lng": None})
DAB.append({"id": "dnew", "code": "BGFI-BZV-MARCHE-TOTAL-1", "site_id": None, "marque": "Wincor", "modele": "ProCash 280",
            "numero_serie": None, "ville": "Brazzaville", "origine": "nouveau_a_verifier", "agence_saisie": "BGFI — Marché Total", "code_banque": None})

SYS_OK = {"version_windows": "Windows 10 IoT LTSC", "logiciel": "ProTopas", "logiciel_version": "5.2", "heure_correcte": True, "espace_disque_go": "40",
          "test_interne": "Tous OK", "antiskimming": True, "licences": {"antivirus": "actif", "atmeye": "actif", "vynamic_view": "actif"},
          "image_systeme": "sauvegardee", "camera": "ok"}
CLO = {"gestionnaire_nom": "M. Mabiala"}
def fiche(id_, dab, statut, arr, dep, ident=None, sysm=None, **k):
    return {"id": id_, "dab_id": dab, "consultant_id": "chaker", "statut": statut, "arrivee_at": arr, "depart_at": dep,
            "arrivee_lat": -4.26, "arrivee_lng": 15.24, "arrivee_precision": 12, "gps_motif": None, "maj_at": dep or arr,
            "identification": {"numero_serie": "53100" + id_.upper(), "modele": "ProCash 280", "liste_juste": True, **(ident or {})},
            "systeme": sysm or SYS_OK, "cloture": CLO, "sans_signature": False, "motif_renvoi": None, **k}
FICHES = [
    fiche("v1", "d0", "validee", "2026-12-07T08:10:00Z", "2026-12-07T10:05:00Z"),
    fiche("v2", "d1", "validee", "2026-12-07T10:30:00Z", "2026-12-07T12:20:00Z"),
    fiche("v3", "d2", "validee", "2026-12-07T13:10:00Z", "2026-12-07T15:00:00Z"),
    fiche("v4", "d3", "validee", "2026-12-08T08:05:00Z", "2026-12-08T09:55:00Z"),
    fiche("a1", "d4", "terminee", "2026-12-08T10:20:00Z", "2026-12-08T12:15:00Z",
          {"numero_serie": "5310098765", "liste_juste": False, "ville": "Brazzaville", "agence": "Zando Marché", "code_affiche": "BGFI-ZANDO-01"}),
    fiche("r1", "d5", "renvoyee", "2026-12-08T13:00:00Z", "2026-12-08T14:40:00Z", motif_renvoi="Photo de la plaque floue, reprendre"),
    fiche("a2", "d6", "terminee", "2026-12-09T08:05:00Z", "2026-12-09T10:00:00Z"),
    fiche("a3", "d7", "terminee", "2026-12-09T10:20:00Z", "2026-12-09T11:05:00Z", None,
          {**SYS_OK, "licences": {"antivirus": "inactive", "atmeye": "absent", "vynamic_view": "inconnu"}, "image_systeme": "absente", "camera": "panne"}),
    fiche("a4", "dnew", "terminee", "2026-12-09T11:30:00Z", "2026-12-09T12:25:00Z", {"numero_serie": "5310011723"}),
    fiche("b1", "d8", "brouillon", "2026-12-09T12:40:00Z", None, maj_at="2026-12-09T13:18:00Z"),
]
SIGNAUX = [{"fiche_id": "a3", "douteux": True, "raisons": ["Visite de moins de 60 min", "GPS non comparable (site sans coordonnées)"], "sans_signature": False},
           {"fiche_id": "a4", "douteux": True, "raisons": ["Visite de moins de 60 min", "GPS non comparable (site sans coordonnées)"], "sans_signature": False}]
for f in FICHES:
    if f["id"] not in ("a3", "a4"): SIGNAUX.append({"fiche_id": f["id"], "douteux": False, "raisons": ["GPS non comparable (site sans coordonnées)"], "sans_signature": False})
MODULES = ["Lecteur de carte", "EPP", "Écran", "Distributeur", "Cassettes", "Imprimantes", "PC", "Portes / serrures", "Onduleur"]
REPONSES, ETATS, PIECES, PHOTOS = [], [], [], []
for f in FICHES:
    if f["statut"] == "brouillon": continue
    for it in c.CHECK:
        nok = (f["id"], it["id"]) in {("a1", "CHK-P102"), ("a3", "CHK-P112"), ("a2", "CHK-P123")}
        REPONSES.append({"fiche_id": f["id"], "item_id": it["id"], "valeur": "NOK" if nok else "OK", "commentaire": "Ventilateur bruyant" if nok else None})
    for m in MODULES:
        use = (f["id"], m) in {("a1", "Distributeur"), ("a3", "Imprimantes")}
        ETATS.append({"fiche_id": f["id"], "module": m, "etat": "Use" if use else "Bon", "commentaire": "Courroie usée" if use else None})
    if f["id"] == "a1": PIECES.append({"id": "p1", "fiche_id": "a1", "module": "Distributeur", "pn": "01750000000", "pn_libre": None, "quantite": 2})
    if f["id"] == "a3": PIECES.append({"id": "p2", "fiche_id": "a3", "module": "Imprimantes", "pn": None, "pn_libre": "Barre thermique TP07", "quantite": 1})
    cibles = ["plaque", "journal", "ticket", "item:CHK-P111"] + ([] if f["id"] == "a4" else ["signature"])
    for cb in cibles: PHOTOS.append({"id": f"{f['id']}-{cb}", "fiche_id": f["id"], "cible": cb, "storage_path": f"fiches/{f['id']}/{cb}.jpg", "recu_at": f["depart_at"]})
REFUS = [{"id": "x1", "table_nom": "photos", "cle": "a4-signature", "motif": "Payload too large", "at": "2026-12-09T12:26:00Z"}]

c.DATA.update({"profils": [{"id": c.UID, "role": "admin", "actif": True}], "dab": DAB, "sites": SITES, "banques": BANQUES, "fiches": FICHES, "v_fiches_signaux": SIGNAUX,
               "reponses_checklist": REPONSES, "etats_modules": ETATS, "pieces_a_prevoir": PIECES, "photos": PHOTOS, "refus_sync": REFUS,
               "alertes_traitees": [], "historique_fiches": [],
               "parametres": [{"cle": "objectif_jour", "valeur": "3"}, {"cle": "heure_debut", "valeur": "9"}, {"cle": "heure_fin", "valeur": "17"}]})
for f in FICHES:
    for r in c.CHECK: r.setdefault("actif", True)

def filtre(u, rows):
    for col, val in re.findall(r"[?&](\w+)=eq\.([^&]+)", u): rows = [x for x in rows if str(x.get(col)) == val]
    for col, vals in re.findall(r"[?&](\w+)=in\.\(([^)]*)\)", u): rows = [x for x in rows if str(x.get(col)) in vals.replace('"', '').split(",")]
    return rows

def route(r):
    u = r.request.url
    if "/auth/v1/token" in u:
        from datetime import datetime
        exp = int(datetime.fromisoformat(HORLOGE.replace("Z", "+00:00")).timestamp()) + 3600 * 24
        return r.fulfill(json={"access_token": "x.y.z", "token_type": "bearer", "expires_in": 86400, "expires_at": exp,
                               "refresh_token": "r", "user": {"id": c.UID, "aud": "authenticated", "email": "a@test"}})
    if "photos.demo" in u: return r.fulfill(body=PHOTO, content_type="image/jpeg")
    if "/storage/v1/object/sign" in u:
        chemins = json.loads(r.request.post_data or "{}").get("paths", [])
        return r.fulfill(json=[{"path": p, "signedURL": f"/photos/{p}", "signedUrl": f"https://photos.demo/{p}"} for p in chemins])
    if "/rest/v1/" in u and r.request.method == "GET":
        t = u.split("/rest/v1/")[1].split("?")[0]
        rows = filtre(u, list(c.DATA.get(t, [])))
        if t == "dab" and "sites" in u: rows = [{**d, "sites": next((s for s in SITES if s["id"] == d["site_id"]), None)} for d in rows]
        if "order=maj_at.desc" in u: rows = sorted(rows, key=lambda x: x.get("maj_at") or "", reverse=True)[:1]
        if "order=recu_at.desc" in u: rows = sorted(rows, key=lambda x: x.get("recu_at") or "", reverse=True)[:1]
        if "vnd.pgrst.object" in (r.request.headers.get("accept") or ""): return r.fulfill(json=rows[0] if rows else None)
        return r.fulfill(json=rows)
    return c.route(r)

def ouvrir(p, largeur, hauteur):
    ctx = p.new_context(viewport={"width": largeur, "height": hauteur}, locale="fr-FR", timezone_id="America/Toronto")
    ctx.route("**/*", lambda r: route(r) if ("supabase.co" in r.request.url or "photos.demo" in r.request.url) else r.continue_())
    pg = ctx.new_page(); pg.clock.set_fixed_time(HORLOGE)
    err = []; pg.on("pageerror", lambda e: err.append(str(e)))
    pg.goto(sys.argv[1]); pg.fill("input[type=email]", "a@test"); pg.fill("input[type=password]", "x"); pg.click("button.principal")
    pg.wait_for_selector("text=Suivi du relevé Wincor"); pg.wait_for_timeout(800)
    return ctx, pg, err

if __name__ == "__main__":
    OUT = Path(sys.argv[2]); OUT.mkdir(exist_ok=True)
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path="/usr/bin/google-chrome", args=["--no-sandbox"])
        p.new_context = b.new_context
        ctx, pg, err = ouvrir(p, 1440, 900)
        pg.screenshot(path=OUT / "d1-suivi-ecran.png"); pg.screenshot(path=OUT / "d2-suivi-complet.png", full_page=True)
        pg.click("button:has-text('Constats banque et pièces')"); pg.wait_for_selector("h1:has-text('Constats banque et pièces')"); pg.wait_for_timeout(500)
        pg.screenshot(path=OUT / "d3-a-signaler.png", full_page=True)
        pg.click("button:has-text('← Suivi')"); pg.wait_for_selector("text=Suivi du relevé Wincor")
        pg.click("button:has-text('Valider les fiches'), button:has-text('Fiches à valider')"); pg.wait_for_selector("text=Identification — base / relevé"); pg.wait_for_timeout(800)
        pg.screenshot(path=OUT / "d4-fiche-a-valider-1.png", full_page=True)
        for n in range(2, 5):
            pg.click("button:has-text('Valider et mettre à jour le DAB')") if pg.query_selector("button.principal:not([disabled]):has-text('Valider et mettre à jour')") else None
            pg.wait_for_timeout(600)
            pg.screenshot(path=OUT / f"d{3+n}-apres-validation-{n-1}.png", full_page=True)
            if pg.query_selector("button.suivante"): pg.click("button.suivante"); pg.wait_for_timeout(800)
            else: break
        print("erreurs JS bureau :", err); ctx.close()
        ctx, pg, err = ouvrir(p, 390, 844)
        pg.screenshot(path=OUT / "t1-suivi-telephone.png", full_page=True)
        pg.locator("td:has-text('ATM BPC WC26 CHU2')").first.click(); pg.wait_for_timeout(800)
        pg.screenshot(path=OUT / "t2-fiche-telephone.png", full_page=True)
        print("erreurs JS téléphone :", err); ctx.close(); b.close()
