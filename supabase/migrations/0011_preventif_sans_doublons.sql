-- Préventif allégé : les points déjà demandés ailleurs dans la fiche sont retirés (désactivés, l'historique reste).
update checklist_items set actif = false where id in (
  'CHK-P110',  -- Caméra frontale        → Système › Caméra
  'CHK-P127',  -- Tension secteur/terre  → pas de multimètre pendant la tournée
  'CHK-P131',  -- Journaux d'erreurs     → Système (photo du journal, heure, espace disque)
  'CHK-P132'); -- Test interne           → Système › Test interne
update checklist_items set libelle = 'Aucun dispositif frauduleux (skimmer)',
  consigne = 'Vérifier qu''aucun dispositif étranger n''est posé sur le lecteur, le clavier ou la façade. Le kit de protection anti-skimming se renseigne en Système.'
  where id = 'CHK-P130';
update checklist_items set commentaire_requis = false,
  consigne = 'Rappeler : air comprimé au moins 1 fois / 20 jours, billets conformes, retrait des cartes ou objets coincés. Le nom du gestionnaire se note en Clôture.'
  where id = 'CHK-P133';
update checklist_items set consigne = 'Imprimer un ticket test (sa photo se prend en Clôture). Barre thermique à remplacer → Pas OK et déclarer la pièce.'
  where id = 'CHK-P123';
