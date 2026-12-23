#!/usr/bin/env python3
"""Génère privileges.sql à partir des instructions GRANT/REVOKE de supabase/migrations/*.sql.

Pourquoi : la sauvegarde (pg_dump --no-privileges) ne contient aucun droit. Sur un nouveau projet Supabase, les
fonctions seraient exécutables par PUBLIC (donc par anon) tant que ces droits ne sont pas rejoués.
Anti-dérive : test_privileges.py échoue si privileges.sql ne correspond plus exactement à ce que ce script tire des
migrations ; après une migration qui touche aux droits, relancer ce script et committer privileges.sql.

Usage : python3 scripts/sauvegarde/generer_privileges.py            (réécrit privileges.sql)
"""
import os
import re
import sys

ICI = os.path.dirname(os.path.abspath(__file__))
DEPOT = os.path.dirname(os.path.dirname(ICI))
MIGRATIONS = os.path.join(DEPOT, "supabase", "migrations")
FICHIER = os.path.join(ICI, "privileges.sql")

ENTETE = """-- Droits (GRANT/REVOKE) de l'application, à rejouer APRÈS le chargement d'une sauvegarde dans un nouveau projet
-- Supabase (la sauvegarde est faite avec --no-privileges : elle ne contient aucun droit).
-- FICHIER GÉNÉRÉ — ne pas modifier à la main : python3 scripts/sauvegarde/generer_privileges.py
-- Source : toutes les instructions grant/revoke de supabase/migrations/*.sql, dans l'ordre des migrations ; pour une
-- instruction répétée, seule la dernière occurrence est gardée. test_privileges.py échoue si ce fichier dérive.
-- Rejouable sans risque (idempotent). Exécution : psql "<chaîne>" -X -v ON_ERROR_STOP=1 -f privileges.sql
set search_path = public;
"""


def _sans_commentaires(sql):
    return re.sub(r"--[^\n]*", "", sql)


def extraire(sql):
    """Instructions grant/revoke (début de ligne), normalisées : minuscules, espaces simples."""
    texte = _sans_commentaires(sql)
    trouvees = [re.sub(r"\s+", " ", m.group(0)).strip().lower()
                for m in re.finditer(r"(?im)^[ \t]*(?:grant|revoke)\b[^;]*;", texte)]
    mots = len(re.findall(r"(?i)\b(?:grant|revoke)\b", texte))
    if mots != len(trouvees):
        raise ValueError("grant/revoke hors d'une instruction simple en début de ligne : "
                         "adapter generer_privileges.py (le droit ne doit pas être oublié).")
    return trouvees


def dedoublonner(instructions):
    """Garde la dernière occurrence de chaque instruction, dans l'ordre de ces dernières occurrences."""
    vues, resultat = set(), []
    for instr in reversed(instructions):
        if instr not in vues:
            vues.add(instr)
            resultat.append(instr)
    return resultat[::-1]


def generer(dossier_migrations=MIGRATIONS):
    toutes = []
    for nom in sorted(os.listdir(dossier_migrations)):
        if nom.endswith(".sql"):
            with open(os.path.join(dossier_migrations, nom), encoding="utf-8") as f:
                toutes.extend(extraire(f.read()))
    return ENTETE + "\n".join(dedoublonner(toutes)) + "\n"


if __name__ == "__main__":
    contenu = generer()
    with open(FICHIER, "w", encoding="utf-8") as f:
        f.write(contenu)
    print(f"privileges.sql écrit ({contenu.count(chr(10))} lignes).")
    sys.exit(0)
