-- Suivi : réglages des alertes, alertes marquées « Traité » par l'administrateur, refus d'envoi remontés par la tablette.
insert into parametres (cle, valeur) values
  ('objectif_jour', '3'), ('heure_debut', '9'), ('heure_fin', '17'), ('jours_ouvres', '1,2,3,4,5'),
  ('silence_max_minutes', '120'), ('fiche_ouverte_max_minutes', '240'), ('validation_max_heures', '24')
on conflict (cle) do nothing;

create table alertes_traitees (
  cle text primary key,
  par uuid not null default auth.uid() references auth.users(id),
  at timestamptz not null default now()
);
alter table alertes_traitees enable row level security;
create policy alertes_traitees_admin on alertes_traitees for all to authenticated
  using (role_courant() = 'admin') with check (role_courant() = 'admin');

create table refus_sync (
  id uuid primary key default gen_random_uuid(),
  consultant_id uuid not null default auth.uid() references auth.users(id),
  table_nom text not null,
  cle text not null,
  motif text not null,
  at timestamptz not null default now(),
  unique (consultant_id, table_nom, cle)
);
alter table refus_sync enable row level security;
-- la tablette déclare ses propres refus et les retire quand l'envoi finit par passer
create policy refus_sync_declarer on refus_sync for insert to authenticated with check (consultant_id = auth.uid());
create policy refus_sync_maj on refus_sync for update to authenticated using (consultant_id = auth.uid()) with check (consultant_id = auth.uid());
create policy refus_sync_retirer on refus_sync for delete to authenticated using (consultant_id = auth.uid() or role_courant() = 'admin');
create policy refus_sync_lire on refus_sync for select to authenticated using (consultant_id = auth.uid() or role_courant() = 'admin');
