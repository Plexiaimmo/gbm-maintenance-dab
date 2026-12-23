#!/usr/bin/env python3
"""Rétention des sauvegardes de base : supprime AAAA-MM-JJ.sql.gz et AAAA-MM-JJ.comptes.txt de plus de N jours.

Usage : retention.py <dossier_base> [jours=30]   (jours >= 30 imposé)
Seuls les fichiers dont le nom suit exactement le modèle sont touchés ; la sauvegarde la plus récente
est toujours conservée, même si elle dépasse la limite (sauvegardes arrêtées).
"""
import os
import re
import sys
from datetime import date, datetime, timezone

MODELE = re.compile(r"^(\d{4}-\d{2}-\d{2})\.(sql\.gz|comptes\.txt)$")
MINIMUM = 30


def _date(nom):
    m = MODELE.match(nom)
    if not m:
        return None
    try:
        return date.fromisoformat(m.group(1))
    except ValueError:
        return None


def a_supprimer(noms, aujourdhui, jours=MINIMUM):
    if jours < MINIMUM:
        raise ValueError(f"La conservation ne peut pas descendre sous {MINIMUM} jours.")
    datees = {n: _date(n) for n in noms}
    datees = {n: d for n, d in datees.items() if d is not None}
    if not datees:
        return []
    derniere = max(datees.values())
    return sorted(n for n, d in datees.items() if (aujourdhui - d).days > jours and d != derniere)


def appliquer(dossier, aujourdhui, jours=MINIMUM):
    anciens = a_supprimer(os.listdir(dossier), aujourdhui, jours)
    for nom in anciens:
        os.remove(os.path.join(dossier, nom))
    return len(anciens)


def main(argv):
    if len(argv) not in (2, 3):
        print("Usage : retention.py <dossier_base> [jours]")
        return 2
    jours = int(argv[2]) if len(argv) == 3 else MINIMUM
    if not os.path.isdir(argv[1]):
        print("Aucun dossier de sauvegardes de base à nettoyer.")
        return 0
    n = appliquer(argv[1], datetime.now(timezone.utc).date(), jours)
    print(f"Anciennes sauvegardes supprimées : {n}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
