-- 0014 : un refus d'envoi est rattaché à sa fiche, pour que l'administrateur voie le DAB concerné.
-- Colonne facultative : une tablette encore à l'ancienne version continue de déclarer ses refus sans elle.
alter table refus_sync add column if not exists fiche_id uuid;
