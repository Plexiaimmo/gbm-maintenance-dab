"""Garde-fou de publication : la Terrain ne doit jamais changer pendant les
heures de travail de Brazzaville (09:00 inclus à 17:00 exclu, tous les jours).

Un changement du Bureau seul laisse sw.js identique : il est donc libre.
Bibliothèque standard uniquement.
"""
import sys
import urllib.request
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

FUSEAU = ZoneInfo("Africa/Brazzaville")
DEBUT = 9
FIN = 17


def terrain_change(nouveau, en_ligne):
    """Vrai si la Terrain construite diffère de celle en ligne (absente => vrai)."""
    if en_ligne is None:
        return True
    return nouveau != en_ligne


def heure_interdite(maintenant_utc):
    """Vrai de 09:00 inclus à 17:00 exclu à Brazzaville. Datetime aware requis."""
    locale = maintenant_utc.astimezone(FUSEAU)
    return DEBUT <= locale.hour < FIN


def lire_en_ligne(url, delai=20):
    """Octets du sw.js en ligne, ou None si absent ou injoignable."""
    try:
        with urllib.request.urlopen(url, timeout=delai) as reponse:
            if reponse.status != 200:
                return None
            return reponse.read()
    except Exception:
        return None


def principal(argv, maintenant_utc=None):
    args = [a for a in argv if a != "--forcer"]
    forcer = "--forcer" in argv
    if len(args) != 2:
        print("Usage : garde_horaire.py <sw.js neuf> <url du sw.js en ligne> [--forcer]")
        return 2
    with open(args[0], "rb") as f:
        nouveau = f.read()
    maintenant = maintenant_utc or datetime.now(timezone.utc)
    if not terrain_change(nouveau, lire_en_ligne(args[1])):
        print("Terrain inchangée")
        return 0
    if heure_interdite(maintenant):
        if forcer:
            print("ATTENTION : publication forcée de la Terrain pendant les heures de travail de Brazzaville.")
            return 0
        print(
            "Publication de la Terrain refusée : il est "
            + maintenant.astimezone(FUSEAU).strftime("%H:%M")
            + " à Brazzaville (9 h–17 h). Relancez après 17 h ou avec forcer."
        )
        return 1
    print("Terrain modifiée, hors heures de travail")
    return 0


if __name__ == "__main__":
    sys.exit(principal(sys.argv[1:]))
