-- Seuil de « visite trop courte » : 30 minutes (posé à la main en production le 9 déc. 2026 ; versionné ici
-- pour qu'une base reconstruite retrouve la même valeur). Sans effet si la valeur est déjà 30.
insert into parametres values ('duree_min_minutes', '30')
on conflict (cle) do update set valeur = excluded.valeur;
