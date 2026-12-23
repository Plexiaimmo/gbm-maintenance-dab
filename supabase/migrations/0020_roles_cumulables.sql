-- 0020 : rôles cumulables, délai de 7 jours après désactivation, révocation des sessions.
-- Rétrocompatibilité : profils.role reste rempli (rôle principal) ; un compte existant garde exactement son rôle
-- (role = 'consultant' ⇒ roles = {consultant}) ; role_courant() rend la même valeur qu'avant pour un compte actif.

alter table profils add column roles text[] not null default '{}';
alter table profils add column desactive_le timestamptz;
alter table profils add column revoque_le timestamptz;
alter table profils add column mdp_provisoire boolean not null default false;
alter table profils add constraint profils_roles_check
  check (roles <@ array['admin','superviseur','technicien','magasinier','consultant','lecture']);
alter table profils drop constraint profils_role_check;
alter table profils add constraint profils_role_check
  check (role in ('admin','superviseur','technicien','magasinier','consultant','lecture'));

-- Rôle principal : admin > superviseur > consultant > technicien > magasinier > lecture
create function role_principal(r text[]) returns text
language sql immutable set search_path = public as $$
  select case
    when 'admin' = any(r) then 'admin'
    when 'superviseur' = any(r) then 'superviseur'
    when 'consultant' = any(r) then 'consultant'
    when 'technicien' = any(r) then 'technicien'
    when 'magasinier' = any(r) then 'magasinier'
    when 'lecture' = any(r) then 'lecture'
  end
$$;

-- roles vide (ancien client qui n'écrit que role) ⇒ roles := {role} ; sinon role := rôle principal de roles.
-- Modifier role seul sur un compte existant est refusé (sinon le rôle principal l'écraserait en silence).
-- Désactivation datée (point de départ du délai de grâce), effacée à la réactivation.
-- Coupure des sessions (revoque_le) : toujours datée à l'horloge de la base, quelle que soit la valeur envoyée
-- (la fonction serveur n'envoie qu'un signal ; le délai de grâce et la coupure se comparent ainsi à la même horloge).
create function profils_roles_sync() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' and new.role is distinct from old.role and new.roles is not distinct from old.roles then
    raise exception 'Modifiez la colonne roles, pas role.' using errcode = 'check_violation';
  end if;
  if new.roles is null or cardinality(new.roles) = 0 then
    if new.role is not null then new.roles := array[new.role]; end if;
  else
    new.role := role_principal(new.roles);
  end if;
  if tg_op = 'UPDATE' then
    if old.actif and not new.actif then new.desactive_le := now();
    elsif not old.actif and new.actif then new.desactive_le := null;
    end if;
    if new.revoque_le is not null and new.revoque_le is distinct from old.revoque_le then new.revoque_le := now(); end if;
  elsif new.revoque_le is not null then
    new.revoque_le := now();
  end if;
  return new;
end $$;
create trigger profils_roles_sync before insert or update on profils
  for each row execute function profils_roles_sync();

-- Remplissage des comptes existants (Chaker : role = 'consultant' ⇒ roles = {consultant}, role inchangé)
update profils set roles = array[role] where roles = '{}';

-- Début de la session du jeton : le plus petit horodatage (secondes) de la revendication amr. GoTrue le pose à la
-- connexion et le garde à chaque rafraîchissement (contrairement à iat, renouvelé à chaque jeton). amr absent ou
-- mal formé ⇒ null, jamais d'erreur.
create function debut_session() returns timestamptz
language sql stable security definer set search_path = public as $$
  select to_timestamp(min((e->>'timestamp')::double precision))
  from jsonb_array_elements(case when jsonb_typeof(auth.jwt()->'amr') = 'array' then auth.jwt()->'amr' else '[]'::jsonb end) e
  where jsonb_typeof(e->'timestamp') = 'number'
$$;

-- Le compte connecté peut-il encore agir ? Tout se juge sur la session (debut_session), pas sur le jeton :
--   - sessions coupées (tablette perdue) : seule une session ouverte APRÈS la coupure est acceptée, même si le compte
--     a été réactivé (une ancienne session rafraîchie reste refusée) ;
--   - compte désactivé : pendant 7 jours, seule une session ouverte AVANT la désactivation est acceptée (la tablette
--     envoie ce qu'elle contient) ; une nouvelle connexion n'a plus rien.
-- Sans début de session connu (amr absent), les deux comparaisons sont nulles : refus. Un compte actif sans coupure
-- n'est pas concerné (accepté avec ou sans amr).
create function autorise_courant() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from profils p, (select debut_session() as debut) s
    where p.id = auth.uid()
      and (p.revoque_le is null or s.debut > p.revoque_le)
      and (p.actif or (p.desactive_le > now() - interval '7 days' and s.debut < p.desactive_le))
  )
$$;

-- Rôle principal du compte autorisé ; pendant le délai de grâce, seuls les rôles de saisie
-- (consultant, technicien, magasinier) restent, pour envoyer ce que la tablette contient encore.
create or replace function role_courant() returns text
language sql stable security definer set search_path = public as $$
  select case when not actif and role in ('admin','superviseur','lecture') then null else role end
  from profils
  where id = auth.uid() and autorise_courant()
$$;

-- Le compte connecté, actif (pas de délai de grâce), a-t-il ce rôle parmi ses rôles cumulés ?
create function a_role(r text) returns boolean
language sql stable security definer set search_path = public as $$
  select autorise_courant() and exists (
    select 1 from profils where id = auth.uid() and actif and r = any(roles)
  )
$$;

-- Règles d'accès par identité (auth.uid()) : elles exigent aussi autorise_courant().
-- (Celles qui passent par role_courant() l'exigent déjà ; la lecture de son propre profil reste permise.)
create or replace function fiche_modifiable(f uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select autorise_courant() and exists (
    select 1 from fiches
    where id = f and consultant_id = auth.uid()
      and statut in ('brouillon','terminee','renvoyee')
  )
$$;

-- Lecture seule (direction) : tout voir dans le Bureau (fiches, lignes filles, historique, photos), sans rien modifier :
-- `or a_role('lecture')` dans les seules règles de lecture (compte actif, session non coupée).
drop policy fiches_lecture on fiches;
create policy fiches_lecture on fiches for select to authenticated
  using ((consultant_id = auth.uid() and autorise_courant()) or role_courant() in ('admin','superviseur') or a_role('lecture'));
drop policy fiches_modif_consultant on fiches;
create policy fiches_modif_consultant on fiches for update to authenticated
  using (consultant_id = auth.uid() and autorise_courant() and statut in ('brouillon','terminee','renvoyee'))
  with check (consultant_id = auth.uid() and autorise_courant() and statut in ('brouillon','terminee'));

do $$
declare t text;
begin
  foreach t in array array['reponses_checklist','etats_modules','pieces_a_prevoir','photos'] loop
    execute format('drop policy %1$s_lecture on %1$s', t);
    execute format('create policy %1$s_lecture on %1$s for select to authenticated using (fiche_modifiable(fiche_id) or (autorise_courant() and exists (select 1 from fiches f where f.id = fiche_id and f.consultant_id = auth.uid())) or role_courant() in (''admin'',''superviseur'') or a_role(''lecture''))', t);
  end loop;
end $$;

drop policy historique_lecture on historique_fiches;
create policy historique_lecture on historique_fiches for select to authenticated
  using (role_courant() in ('admin','superviseur') or a_role('lecture')
         or (autorise_courant() and exists (select 1 from fiches f where f.id = fiche_id and f.consultant_id = auth.uid())));

drop policy refus_sync_declarer on refus_sync;
create policy refus_sync_declarer on refus_sync for insert to authenticated
  with check (consultant_id = auth.uid() and autorise_courant());
drop policy refus_sync_maj on refus_sync;
create policy refus_sync_maj on refus_sync for update to authenticated
  using (consultant_id = auth.uid() and autorise_courant()) with check (consultant_id = auth.uid() and autorise_courant());
drop policy refus_sync_retirer on refus_sync;
create policy refus_sync_retirer on refus_sync for delete to authenticated
  using ((consultant_id = auth.uid() and autorise_courant()) or role_courant() = 'admin');
drop policy refus_sync_lire on refus_sync;
create policy refus_sync_lire on refus_sync for select to authenticated
  using ((consultant_id = auth.uid() and autorise_courant()) or role_courant() = 'admin');

drop policy photos_lecture on storage.objects;
create policy photos_lecture on storage.objects for select to authenticated
  using (bucket_id = 'photos' and (
    public.role_courant() in ('admin','superviseur') or public.a_role('lecture')
    or (public.autorise_courant() and exists (select 1 from public.fiches f
               where f.id::text = (storage.foldername(name))[2] and f.consultant_id = auth.uid()))));

-- Droits d'exécution (comme 0003b_durcissement.sql)
revoke execute on function role_principal(text[]) from public, anon;
revoke execute on function debut_session() from public, anon;
revoke execute on function autorise_courant() from public, anon;
revoke execute on function a_role(text) from public, anon;
revoke execute on function profils_roles_sync() from public, anon, authenticated;
grant execute on function role_principal(text[]) to authenticated;
grant execute on function debut_session() to authenticated;
grant execute on function autorise_courant() to authenticated;
grant execute on function a_role(text) to authenticated;
