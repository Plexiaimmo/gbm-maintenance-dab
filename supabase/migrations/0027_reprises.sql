-- Reprises de la seconde version : portée du relevé Wincor, travail d'un préventif transformé en appel.

-- ───────── dab.releve : le DAB est dans la tournée du consultant ─────────
-- Tous les DAB actuels y sont ; ensuite, seulement ceux que le consultant ajoute lui-même. Un import d'autres marques
-- ou un DAB ajouté par un technicien n'allonge donc jamais sa liste. L'admin peut changer la réponse dans la fiche du DAB.
-- (valeur posée par la structure et non par un « update » : pas une ligne de journal par DAB)
alter table dab add column releve boolean not null default true;
alter table dab alter column releve drop default;
create function dab_portee_releve() returns trigger language plpgsql security definer set search_path = public as $$
begin new.releve := coalesce(new.releve, auth.uid() is null or role_saisie('consultant')); return new; end $$;
create trigger dab_portee_releve before insert on dab for each row execute function dab_portee_releve();
-- Fusion de doublons (0026) : si le DAB supprimé était dans la tournée, celui qu'on garde y entre.
create function dab_fusion_releve() returns trigger language plpgsql security definer set search_path = public as $$
begin update dab set releve = true where id = new.nouveau and not releve and exists (select 1 from dab where id = new.ancien and releve); return new; end $$;
create trigger dab_fusion_releve after insert on dab_fusionnes for each row execute function dab_fusion_releve();

-- ───────── Travaux à planifier : jusqu'à un appel, puis avec lui ─────────
create function appel_pour_travail(p_travail uuid, p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare t travaux; v_id uuid := (p->>'id')::uuid;
begin
  if not est_superviseur() then raise exception 'Réservé aux superviseurs' using errcode = '42501'; end if;
  select * into t from travaux where id = p_travail for update;
  if not found or t.statut <> 'a_faire' then perform refuser('Ce travail est déjà clos.'); end if;
  if t.appel_id = v_id then return v_id; end if;  -- même envoi rejoué
  if not travail_a_planifier(t) then perform refuser('Un appel existe déjà pour ce travail.'); end if;
  perform creer_appel(p || jsonb_build_object('dab_id', t.dab_id));
  update travaux set appel_id = v_id where id = t.id;
  return v_id;
end $$;
-- À planifier : pas d'appel, ou un appel qui s'est terminé sans remettre en service. Le lien reste, car un tel appel peut
-- encore changer d'état (fiche renvoyée puis corrigée, visite arrivée en retard).
create function travail_a_planifier(t travaux) returns boolean language sql stable security definer set search_path = public as $$
  select t.statut = 'a_faire' and not exists (select 1 from appels where id = t.appel_id and statut not in ('annule', 'sans_suite', 'hors_gbm'))
$$;
-- L'appel est réglé : le travail est fait. L'appel est un doublon fusionné : le travail suit l'appel gardé.
create function travaux_suivre_appel() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.fusionne_dans is not null then update travaux set appel_id = new.fusionne_dans where appel_id = new.id and statut = 'a_faire';
  elsif new.statut in ('cloture', 'resolu_distance') then update travaux set statut = 'fait', clos_par = auth.uid(), clos_at = now() where appel_id = new.id and statut = 'a_faire'; end if;
  return new;
end $$;
create trigger appels_travaux after update of statut on appels for each row when (old.statut is distinct from new.statut) execute function travaux_suivre_appel();

-- ───────── Fiches du relevé supprimées : la tablette ne retire une fiche que sur cette preuve ─────────
-- (Une liste de fiches vide ne prouve rien : c'est aussi la réponse faite à un compte désactivé ou à une tablette coupée.)
create function fiches_supprimees_parmi(p_ids uuid[]) returns setof uuid language sql stable security definer set search_path = public as $$
  select id from fiches_supprimees where id = any(p_ids) and autorise_courant()
$$;

revoke execute on function dab_portee_releve(), dab_fusion_releve(), travaux_suivre_appel() from public, anon, authenticated;
revoke execute on function appel_pour_travail(uuid, jsonb), travail_a_planifier(travaux), fiches_supprimees_parmi(uuid[]) from public, anon;
grant execute on function appel_pour_travail(uuid, jsonb), travail_a_planifier(travaux), fiches_supprimees_parmi(uuid[]) to authenticated;
