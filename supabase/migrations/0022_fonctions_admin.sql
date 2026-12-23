-- 0022 : fonctions d'administration des utilisateurs (écran Utilisateurs du Bureau, fonction serveur gerer-utilisateurs).

-- Travail en cours d'une personne, montré avant sa désactivation (les plans 3 et 4 y ajoutent appels et pièces).
create function en_cours_utilisateur(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not a_role('admin') then raise exception 'Réservé à l''administrateur' using errcode = '42501'; end if;
  return jsonb_build_object(
    'fiches_non_validees', (select count(*) from fiches where consultant_id = p_id and statut <> 'validee'));
end $$;

-- Place occupée, à comparer aux quotas gratuits (base 500 Mo, photos 1 Go).
create function quotas() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not a_role('admin') then raise exception 'Réservé à l''administrateur' using errcode = '42501'; end if;
  return jsonb_build_object(
    'base_octets', pg_database_size(current_database()),
    'photos_octets', coalesce((select sum((metadata->>'size')::bigint) from storage.objects where bucket_id = 'photos'), 0));
end $$;

-- Le compte connecté vient de remplacer son mot de passe provisoire.
-- (Sans effet si rien ne change : pas de ligne de journal inutile ; sans effet avec un jeton révoqué.)
create function mdp_change() returns void
language sql security definer set search_path = public as $$
  update profils set mdp_provisoire = false
  where id = auth.uid() and mdp_provisoire and autorise_courant();
$$;

-- La personne a-t-elle déjà saisi quelque chose ? (sinon seulement, la suppression définitive est permise)
-- Les lignes de journal sur son propre profil (ex. mot de passe provisoire changé) ne comptent pas.
-- Réservé à la fonction serveur (service_role).
create function a_saisi_des_donnees(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from fiches where consultant_id = p_id)
      or exists (select 1 from dab where cree_par = p_id)
      or exists (select 1 from historique_fiches where par = p_id)
      or exists (select 1 from refus_sync where consultant_id = p_id)
      or exists (select 1 from alertes_traitees where par = p_id)
      or exists (select 1 from journal where par = p_id and not (objet = 'profils' and cle = p_id::text))
$$;

-- Droits d'exécution (comme 0003b_durcissement.sql)
revoke execute on function en_cours_utilisateur(uuid) from public, anon;
revoke execute on function quotas() from public, anon;
revoke execute on function mdp_change() from public, anon;
revoke execute on function a_saisi_des_donnees(uuid) from public, anon, authenticated;
grant execute on function en_cours_utilisateur(uuid) to authenticated;
grant execute on function quotas() to authenticated;
grant execute on function mdp_change() to authenticated;
grant execute on function a_saisi_des_donnees(uuid) to service_role;
