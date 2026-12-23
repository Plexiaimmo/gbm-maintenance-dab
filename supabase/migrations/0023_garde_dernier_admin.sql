-- 0023 : garde du dernier admin, garantie par la base (spec 5.2 : « garanties par la base, pas seulement par les
-- écrans »). Toutes les voies sont couvertes : écran Utilisateurs (fonction serveur, service_role), API publique avec
-- le jeton d'un admin (RLS profils_admin), tableau de bord Supabase (postgres).
--   - il reste toujours au moins un admin actif ;
--   - un admin connecté ne peut ni se retirer le rôle admin, ni se désactiver, ni supprimer son propre profil.
-- La fonction serveur garde ses propres contrôles, qui donnent les messages de l'écran ; ceci est le filet.
-- Sans effet sur les comptes existants : aucune ligne n'est modifiée, et seule la modification d'un admin actif
-- déclenche la vérification (Chaker, consultant, n'est jamais concerné).

create function garde_dernier_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Une vérification à la fois : deux retraits simultanés (deux admins qui se rétrogradent l'un l'autre) ne peuvent pas
  -- passer chacun en comptant l'autre. Le verrou est pris avant de compter ; en lecture validée (READ COMMITTED, le
  -- mode de l'API), le comptage qui suit voit donc ce que l'autre transaction a validé entre-temps.
  perform pg_advisory_xact_lock(hashtext('garde_dernier_admin'));
  -- La vérification a lieu à la fin de la transaction : seul l'état final compte (un échange d'admin est permis).
  if exists (select 1 from profils where id = old.id and actif and 'admin' = any(roles)) then
    return null;
  end if;
  if auth.uid() = old.id then
    raise exception 'Vous ne pouvez ni vous retirer le rôle admin, ni désactiver ou supprimer votre propre compte.'
      using errcode = 'check_violation';
  end if;
  if not exists (select 1 from profils where actif and 'admin' = any(roles)) then
    raise exception 'Il doit rester au moins un admin actif.' using errcode = 'check_violation';
  end if;
  return null;
end $$;

-- Après modification ou suppression d'une ligne qui était un admin actif ; vérifié à la validation de la transaction
-- (différé), pour juger l'état final.
create constraint trigger garde_dernier_admin after update or delete on profils
  deferrable initially deferred
  for each row when (old.actif and 'admin' = any(old.roles))
  execute function garde_dernier_admin();

revoke execute on function garde_dernier_admin() from public, anon, authenticated;
