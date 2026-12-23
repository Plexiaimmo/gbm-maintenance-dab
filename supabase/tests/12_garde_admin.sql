-- Garde du dernier admin, garantie par la base (0023) : il reste toujours au moins un admin actif ; un admin ne peut
-- ni se retirer le rôle admin, ni se désactiver, ni supprimer son propre profil. Valable pour toutes les voies :
-- tableau de bord (postgres), fonction serveur (service_role) et API publique avec le jeton de l'admin (RLS).
begin;
\i 00_jeu.sql
-- d1 = seul admin du jeu commun ; c1 = superviseur (deviendra second admin)

-- Structure : déclencheur de contrainte différé (vérifié à la validation de la transaction), fonction fermée à l'API
do $$
declare t record;
begin
  select tgdeferrable, tginitdeferred, tgconstraint <> 0 as contrainte into t
    from pg_trigger where tgrelid = 'public.profils'::regclass and tgname = 'garde_dernier_admin';
  if not found then raise exception 'ECHEC: déclencheur garde_dernier_admin absent'; end if;
  if not (t.tgdeferrable and t.tginitdeferred and t.contrainte) then raise exception 'ECHEC: garde non différée (%)', t; end if;
  if has_function_privilege('anon', 'garde_dernier_admin()', 'execute') or has_function_privilege('authenticated', 'garde_dernier_admin()', 'execute')
    then raise exception 'ECHEC: garde_dernier_admin exécutable par l''API'; end if;
end $$;

-- Dans ce test, la vérification est rendue immédiate pour l'observer avant la fin de la transaction.
set constraints garde_dernier_admin immediate;

-- Tableau de bord (postgres, sans jeton) : le dernier admin actif ne peut ni perdre admin, ni être désactivé, ni supprimé
do $$
begin
  begin
    update profils set roles = '{superviseur}' where id = '00000000-0000-0000-0000-0000000000d1';
    raise exception 'ECHEC: dernier admin rétrogradé (tableau de bord)';
  exception when check_violation then
    if sqlerrm <> 'Il doit rester au moins un admin actif.' then raise exception 'ECHEC: message (%)', sqlerrm; end if;
  end;
  begin
    update profils set actif = false where id = '00000000-0000-0000-0000-0000000000d1';
    raise exception 'ECHEC: dernier admin désactivé (tableau de bord)';
  exception when check_violation then null; end;
  begin
    delete from profils where id = '00000000-0000-0000-0000-0000000000d1';
    raise exception 'ECHEC: dernier admin supprimé (profil)';
  exception when check_violation then null; end;
  begin
    delete from auth.users where id = '00000000-0000-0000-0000-0000000000d1';
    raise exception 'ECHEC: dernier admin supprimé (compte de connexion, cascade)';
  exception when check_violation then null; end;
  -- Un admin inactif ne compte pas
  update profils set roles = '{admin}', actif = false where id = '00000000-0000-0000-0000-0000000000c1';
  begin
    update profils set roles = '{lecture}' where id = '00000000-0000-0000-0000-0000000000d1';
    raise exception 'ECHEC: dernier admin actif rétrogradé alors qu''il ne reste qu''un admin inactif';
  exception when check_violation then null; end;
  -- Les autres comptes et les autres colonnes restent libres
  update profils set nom = 'Admin renommé', mdp_provisoire = true where id = '00000000-0000-0000-0000-0000000000d1';
  update profils set actif = false where id = '00000000-0000-0000-0000-0000000000a1';
  update profils set actif = true where id = '00000000-0000-0000-0000-0000000000a1';
  if (select roles from profils where id = '00000000-0000-0000-0000-0000000000d1') is distinct from '{admin}'::text[]
     or not (select actif from profils where id = '00000000-0000-0000-0000-0000000000d1')
    then raise exception 'ECHEC: le dernier admin a changé malgré les refus'; end if;
end $$;

-- Échange dans une même transaction : la vérification différée ne regarde que l'état final
do $$
begin
  set constraints garde_dernier_admin deferred;
  update profils set roles = '{superviseur}' where id = '00000000-0000-0000-0000-0000000000d1';  -- plus aucun admin un instant
  update profils set actif = true where id = '00000000-0000-0000-0000-0000000000c1';             -- c1 : admin actif
  set constraints garde_dernier_admin immediate;
  if (select count(*) from profils where actif and 'admin' = any(roles)) <> 1 then raise exception 'ECHEC: échange'; end if;
  -- Sans remplaçant, l'état final est refusé au moment de la vérification
  begin
    set constraints garde_dernier_admin deferred;
    update profils set roles = '{superviseur}' where id = '00000000-0000-0000-0000-0000000000c1';
    set constraints garde_dernier_admin immediate;
    raise exception 'ECHEC: plus aucun admin accepté à la vérification différée';
  exception when check_violation then null; end;
  update profils set roles = '{admin}' where id = '00000000-0000-0000-0000-0000000000d1';
end $$;
set constraints garde_dernier_admin immediate;
-- État : d1 et c1 admins actifs

-- API publique avec son propre jeton (RLS : profils_admin) : un admin ne se retire ni admin, ni actif, ni son profil,
-- même s'il reste un autre admin ; il peut modifier l'autre admin et ses propres autres colonnes
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
do $$
declare n int;
begin
  begin
    update profils set roles = '{superviseur}' where id = '00000000-0000-0000-0000-0000000000d1';
    raise exception 'ECHEC: admin qui se retire admin par l''API';
  exception when check_violation then
    if sqlerrm <> 'Vous ne pouvez ni vous retirer le rôle admin, ni désactiver ou supprimer votre propre compte.'
      then raise exception 'ECHEC: message (%)', sqlerrm; end if;
  end;
  begin
    update profils set actif = false where id = '00000000-0000-0000-0000-0000000000d1';
    raise exception 'ECHEC: admin qui se désactive par l''API';
  exception when check_violation then null; end;
  begin
    delete from profils where id = '00000000-0000-0000-0000-0000000000d1';
    raise exception 'ECHEC: admin qui supprime son profil par l''API';
  exception when check_violation then null; end;
  update profils set roles = '{admin,superviseur}', nom = 'Admin' where id = '00000000-0000-0000-0000-0000000000d1';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'ECHEC: admin qui garde admin ne peut plus modifier son profil'; end if;
  perform mdp_change();
  update profils set roles = '{superviseur}' where id = '00000000-0000-0000-0000-0000000000c1';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'ECHEC: admin ne peut pas rétrograder l''autre admin'; end if;
end $$;
-- État : d1 seul admin actif ; c1 superviseur

-- Fonction serveur (service_role, sans auth.uid()) : ses gestes ordinaires passent, le dernier admin reste protégé
reset role;
set local request.jwt.claims = '{}';
set local role service_role;
do $$
begin
  update profils set roles = '{admin}' where id = '00000000-0000-0000-0000-0000000000c1';
  update profils set actif = false where id = '00000000-0000-0000-0000-0000000000d1';   -- il reste c1
  update profils set actif = true where id = '00000000-0000-0000-0000-0000000000d1';
  update profils set roles = '{superviseur}' where id = '00000000-0000-0000-0000-0000000000c1';
  begin
    update profils set roles = '{superviseur}' where id = '00000000-0000-0000-0000-0000000000d1';
    raise exception 'ECHEC: dernier admin rétrogradé par service_role';
  exception when check_violation then null; end;
  begin
    update profils set actif = false where id = '00000000-0000-0000-0000-0000000000d1';
    raise exception 'ECHEC: dernier admin désactivé par service_role';
  exception when check_violation then null; end;
end $$;
reset role;
do $$ begin
  if (select count(*) from profils where actif and 'admin' = any(roles)) <> 1 then raise exception 'ECHEC: état final'; end if;
end $$;
rollback;
