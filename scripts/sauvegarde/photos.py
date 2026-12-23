#!/usr/bin/env python3
"""Sauvegarde des photos du bucket privé « photos » de Supabase Storage.

Usage : photos.py <dossier_des_photos>
Variables d'environnement : SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.

Les photos ne changent jamais une fois envoyées : seules celles qui manquent dans le dossier local sont
téléchargées. Rien n'est jamais supprimé localement (une photo effacée du bucket reste dans la sauvegarde).
Bibliothèque standard uniquement. Ne jamais afficher de clé, d'adresse avec jeton ni de contenu : seuls des
nombres sortent sur la console.
"""
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request

BUCKET = "photos"
PREFIXES = ("fiches", "interventions")  # relevé du consultant ; interventions des techniciens
TAILLE_PAGE = 100
ESSAIS = 4
# <préfixe>/<dossier>/<fichier> : deux segments simples, pas de point initial (.emptyFolderPlaceholder), pas de « .. ».
CHEMIN_VALIDE = re.compile(r"^(?:fiches|interventions)/[A-Za-z0-9_-][A-Za-z0-9._-]*/[A-Za-z0-9_-][A-Za-z0-9._-]*$")


class ErreurSauvegarde(Exception):
    """Message sûr à afficher : jamais d'adresse, de clé ni de contenu."""


def a_telecharger(distants, locaux):
    """Chemins `fiches/<fiche>/<photo>.<ext>` du bucket absents de la copie locale (triés, sans doublon).

    Les objets hors des préfixes connus ou au chemin douteux sont ignorés."""
    chemins = set()
    for objet in distants:
        nom = objet.get("name") if isinstance(objet, dict) else None
        if isinstance(nom, str) and CHEMIN_VALIDE.match(nom) and ".." not in nom.split("/"):
            chemins.add(nom)
    return sorted(chemins - set(locaux))


def fichiers_locaux(dossier):
    """Ensemble des chemins relatifs `fiches/<fiche>/<photo>` déjà présents (hors fichiers partiels .part)."""
    trouves = set()
    for racine, _dossiers, fichiers in os.walk(dossier):
        for f in fichiers:
            if f.endswith(".part"):
                continue
            trouves.add(os.path.relpath(os.path.join(racine, f), dossier).replace(os.sep, "/"))
    return trouves


def parcourir(lister_page, prefixe, taille=TAILLE_PAGE):
    """Toutes les entrées d'un dossier du bucket, page après page (limit/offset) jusqu'à une page courte."""
    entrees, decalage = [], 0
    while True:
        page = lister_page(prefixe, taille, decalage)
        entrees.extend(page)
        if len(page) < taille:
            return entrees
        decalage += taille


def lister_fichiers(lister_page, taille=TAILLE_PAGE):
    """Tous les objets du bucket sous chaque préfixe : on liste les dossiers (un par fiche) puis chaque dossier.

    Chaque résultat est {"name": "fiches/<fiche>/<fichier>"}."""
    fichiers = []
    for prefixe in PREFIXES:
        for dossier in parcourir(lister_page, prefixe, taille):
            if dossier.get("id") is not None:  # un fichier posé directement sous le préfixe : hors format, ignoré
                continue
            base = f"{prefixe}/{dossier['name']}"
            for objet in parcourir(lister_page, base, taille):
                if objet.get("id") is not None:
                    fichiers.append({"name": f"{base}/{objet['name']}"})
    return fichiers


# --- Accès réseau (non couvert par les tests unitaires : validé par la première exécution réelle) ---

def _requete(url, cle, donnees=None):
    corps = None if donnees is None else json.dumps(donnees).encode()
    # Les nouvelles clés « secret » (sb_secret_…) ne sont pas des JWT : elles passent seulement par apikey.
    entetes = {"apikey": cle}
    if not cle.startswith("sb_"):
        entetes["Authorization"] = f"Bearer {cle}"
    if corps is not None:
        entetes["Content-Type"] = "application/json"
    dernier = "inconnue"
    for essai in range(ESSAIS):
        try:
            req = urllib.request.Request(url, data=corps, headers=entetes, method="POST" if corps is not None else "GET")
            with urllib.request.urlopen(req, timeout=60) as rep:
                return rep.read()
        except urllib.error.HTTPError as e:
            dernier = f"HTTP {e.code}"
            if e.code < 500 and e.code != 429:
                break
        except (urllib.error.URLError, TimeoutError, ConnectionError):
            dernier = "réseau"
        time.sleep(2 ** essai)
    raise ErreurSauvegarde(f"requête Storage refusée ou impossible ({dernier})")


def _lister_page_http(base_url, cle):
    def lister_page(prefixe, limite, decalage):
        donnees = {"prefix": prefixe, "limit": limite, "offset": decalage,
                   "sortBy": {"column": "name", "order": "asc"}}
        brut = _requete(f"{base_url}/storage/v1/object/list/{BUCKET}", cle, donnees)
        try:
            page = json.loads(brut)
        except ValueError:
            raise ErreurSauvegarde("réponse de liste illisible")
        if not isinstance(page, list):
            raise ErreurSauvegarde("réponse de liste inattendue")
        return page
    return lister_page


def _telecharger(base_url, cle, chemin, dossier):
    contenu = _requete(f"{base_url}/storage/v1/object/{BUCKET}/{urllib.parse.quote(chemin, safe='/')}", cle)
    if not contenu:
        raise ErreurSauvegarde("photo vide reçue")
    cible = os.path.join(dossier, *chemin.split("/"))
    os.makedirs(os.path.dirname(cible), exist_ok=True)
    partiel = cible + ".part"
    with open(partiel, "wb") as f:
        f.write(contenu)
    os.replace(partiel, cible)


def _principal(argv):
    if len(argv) != 2:
        print("Usage : photos.py <dossier_des_photos>")
        return 2
    dossier = argv[1]
    base_url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
    cle = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not base_url.startswith("https://") or not cle:
        print("ECHEC : SUPABASE_URL (https://…) et SUPABASE_SERVICE_ROLE_KEY sont requis.")
        return 2
    faits, manquants = 0, None
    try:
        distants = lister_fichiers(_lister_page_http(base_url, cle))
        locaux = fichiers_locaux(dossier)
        manquants = a_telecharger(distants, locaux)
        total = len(a_telecharger(distants, set()))
        print(f"Photos dans le bucket : {total} ; déjà sauvegardées : {total - len(manquants)} ; à télécharger : {len(manquants)}")
        for chemin in manquants:
            _telecharger(base_url, cle, chemin, dossier)
            faits += 1
    except ErreurSauvegarde as e:
        print(f"ECHEC : {e}")
        if manquants is not None:
            print(f"Photos téléchargées avant l'arrêt : {faits}")
        return 1
    print(f"Photos téléchargées : {faits}")
    return 0


def main(argv):
    """Point d'entrée : toute exception imprévue donne un message générique (jamais de texte d'exception ni de
    trace, qui pourraient citer la clé) et le code 1."""
    try:
        return _principal(argv)
    except Exception:
        print("ECHEC : erreur inattendue pendant la sauvegarde des photos (détails volontairement non affichés).")
        return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
