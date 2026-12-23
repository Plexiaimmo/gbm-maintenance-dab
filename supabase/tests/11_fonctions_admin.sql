-- Fonctions d'administration (0022) : travail en cours d'une personne, quotas, mot de passe provisoire changé,
-- données déjà saisies (suppression définitive interdite), écriture du journal par la fonction serveur.
begin;
\i 00_jeu.sql
-- A : une fiche brouillon (jeu commun) + une fiche validée, qui ne compte pas
insert into fiches (id, dab_id, consultant_id, statut, arrivee_at) values
 ('40000000-0000-0000-0000-0000000000a2','30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1','validee', now());
-- Photos : 1000 + 234 octets dans le seau photos ; une sans taille ; un autre seau, ignoré
insert into storage.buckets (id, name) values ('autre','autre');
insert into storage.objects (bucket_id, name, metadata) values
 ('photos','fiches/40000000-0000-0000-0000-0000000000a1/p1.jpg','{"size":1000}'),
 ('photos','fiches/40000000-0000-0000-0000-0000000000a1/p2.jpg','{"size":234}'),
 ('photos','fiches/40000000-0000-0000-0000-0000000000a1/p3.jpg', null),
 ('autre','x.bin','{"size":99999}');

-- Droits : rien pour anon ; a_saisi_des_donnees réservé à la fonction serveur (service_role)
do $$
declare f text;
begin
  foreach f in array array['en_cours_utilisateur(uuid)','quotas()','mdp_change()','a_saisi_des_donnees(uuid)'] loop
    if has_function_privilege('anon', f, 'execute') then raise exception 'ECHEC: anon peut exécuter %', f; end if;
  end loop;
  foreach f in array array['en_cours_utilisateur(uuid)','quotas()','mdp_change()'] loop
    if not has_function_privilege('authenticated', f, 'execute') then raise exception 'ECHEC: authenticated ne peut pas exécuter %', f; end if;
  end loop;
  if has_function_privilege('authenticated', 'a_saisi_des_donnees(uuid)', 'execute') then raise exception 'ECHEC: a_saisi_des_donnees ouvert à authenticated'; end if;
  if not has_function_privilege('service_role', 'a_saisi_des_donnees(uuid)', 'execute') then raise exception 'ECHEC: a_saisi_des_donnees fermé à service_role'; end if;
end $$;

-- Admin : fiches non validées de A = 1 ; quotas
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
do $$
declare r jsonb;
begin
  r := en_cours_utilisateur('00000000-0000-0000-0000-0000000000a1');
  if r is distinct from '{"fiches_non_validees": 1, "appels_ouverts": 0, "pieces": 0}'::jsonb then raise exception 'ECHEC: en cours de A (%)', r; end if;
  r := en_cours_utilisateur('00000000-0000-0000-0000-0000000000e1');
  if r is distinct from '{"fiches_non_validees": 0, "appels_ouverts": 0, "pieces": 0}'::jsonb then raise exception 'ECHEC: en cours du technicien (%)', r; end if;
  r := quotas();
  if jsonb_typeof(r->'base_octets') is distinct from 'number' or (r->>'base_octets')::bigint <= 0
    then raise exception 'ECHEC: base_octets (%)', r; end if;
  if jsonb_typeof(r->'photos_octets') is distinct from 'number' or (r->>'photos_octets')::bigint <> 1234
    then raise exception 'ECHEC: photos_octets (%)', r; end if;
end $$;

-- Pas admin (superviseur, magasinier-superviseur, consultant) : erreur 42501
do $$
declare u text;
begin
  foreach u in array array['00000000-0000-0000-0000-0000000000c1','00000000-0000-0000-0000-0000000000f1','00000000-0000-0000-0000-0000000000a1'] loop
    perform set_config('request.jwt.claims', json_build_object('sub', u, 'role', 'authenticated')::text, true);
    begin
      perform en_cours_utilisateur('00000000-0000-0000-0000-0000000000a1');
      raise exception 'ECHEC: en_cours_utilisateur appelé par %', u;
    exception when insufficient_privilege then null; end;
    begin
      perform quotas();
      raise exception 'ECHEC: quotas appelé par %', u;
    exception when insufficient_privilege then null; end;
  end loop;
end $$;

-- Admin dont les sessions ont été coupées (session ouverte avant la coupure) : erreur 42501 aussi
reset role;
set local request.jwt.claims = '{}';
update profils set revoque_le = now() where id = '00000000-0000-0000-0000-0000000000d1';
select set_config('request.jwt.claims', json_build_object('sub','00000000-0000-0000-0000-0000000000d1','role','authenticated',
  'amr', json_build_array(json_build_object('method','password','timestamp', extract(epoch from now() - interval '1 hour')::bigint)))::text, true);
set local role authenticated;
do $$ begin
  begin
    perform quotas();
    raise exception 'ECHEC: quotas dans une session coupée';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set local request.jwt.claims = '{}';
update profils set revoque_le = null where id = '00000000-0000-0000-0000-0000000000d1';

-- mdp_change : remet mdp_provisoire à false pour l'appelant seulement (et pas dans une session coupée)
update profils set mdp_provisoire = true
  where id in ('00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-0000000000e1');
update profils set revoque_le = now() where id = '00000000-0000-0000-0000-0000000000b1';
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
do $$ begin perform mdp_change(); end $$;
select set_config('request.jwt.claims', json_build_object('sub','00000000-0000-0000-0000-0000000000b1','role','authenticated',
  'amr', json_build_array(json_build_object('method','password','timestamp', extract(epoch from now() - interval '1 hour')::bigint)))::text, true);
do $$ begin perform mdp_change(); end $$;
reset role;
set local request.jwt.claims = '{}';
do $$ begin
  if (select mdp_provisoire from profils where id = '00000000-0000-0000-0000-0000000000a1')
    then raise exception 'ECHEC: mdp_change n''a pas remis mdp_provisoire à false'; end if;
  if not (select mdp_provisoire from profils where id = '00000000-0000-0000-0000-0000000000e1')
    then raise exception 'ECHEC: mdp_change a touché un autre compte'; end if;
  if not (select mdp_provisoire from profils where id = '00000000-0000-0000-0000-0000000000b1')
    then raise exception 'ECHEC: mdp_change accepté dans une session coupée'; end if;
end $$;

-- a_saisi_des_donnees : une source de données par compte de test
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-000000000101','u1@test.local'),
 ('00000000-0000-0000-0000-000000000102','u2@test.local'),
 ('00000000-0000-0000-0000-000000000103','u3@test.local'),
 ('00000000-0000-0000-0000-000000000104','u4@test.local'),
 ('00000000-0000-0000-0000-000000000105','u5@test.local');
update dab set cree_par = '00000000-0000-0000-0000-000000000101' where id = '30000000-0000-0000-0000-000000000001';
insert into refus_sync (consultant_id, table_nom, cle, motif) values ('00000000-0000-0000-0000-000000000102','fiches','k','m');
insert into alertes_traitees (cle, par) values ('alerte-test','00000000-0000-0000-0000-000000000103');
insert into historique_fiches (fiche_id, par, action) values ('40000000-0000-0000-0000-0000000000b1','00000000-0000-0000-0000-000000000104','statut');
-- Le technicien change son mot de passe provisoire : ligne de journal sur son propre profil, qui ne compte pas
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
do $$ begin perform mdp_change(); end $$;
reset role;
set local request.jwt.claims = '{}';
do $$ begin
  if not exists (select 1 from journal where par = '00000000-0000-0000-0000-0000000000e1' and objet = 'profils')
    then raise exception 'ECHEC: préparation (mdp_change non journalisé)'; end if;
end $$;

-- La fonction serveur (service_role) écrit le journal avec par explicite, puis interroge a_saisi_des_donnees
set local role service_role;
insert into journal (objet, cle, action, par, apres)
  values ('utilisateur','00000000-0000-0000-0000-0000000000e1','admin','00000000-0000-0000-0000-000000000105','{"action":"roles","roles":["technicien"]}');
do $$
declare u text;
begin
  if (select par from journal where objet = 'utilisateur') is distinct from '00000000-0000-0000-0000-000000000105'::uuid
    then raise exception 'ECHEC: par du journal écrit par service_role'; end if;
  if not a_saisi_des_donnees('00000000-0000-0000-0000-0000000000a1') then raise exception 'ECHEC: fiche non vue'; end if;
  foreach u in array array['101','102','103','104','105'] loop
    if not a_saisi_des_donnees(('00000000-0000-0000-0000-000000000' || u)::uuid) then raise exception 'ECHEC: données de % non vues', u; end if;
  end loop;
  if a_saisi_des_donnees('00000000-0000-0000-0000-0000000000e1') then raise exception 'ECHEC: technicien sans données vu comme ayant saisi'; end if;
  if a_saisi_des_donnees('00000000-0000-0000-0000-0000000000f1') then raise exception 'ECHEC: magasinier sans données vu comme ayant saisi'; end if;
end $$;
rollback;
