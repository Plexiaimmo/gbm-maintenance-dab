-- Rôles cumulables, délai de 7 jours après désactivation, révocation des sessions (0020)
begin;
\i 00_jeu.sql
-- Jeton d'une session ouverte à `debut` (revendication amr de GoTrue : méthode et horodatage en secondes), émis à
-- `emis` (iat, maintenant par défaut). debut null ⇒ jeton sans amr.
create function pg_temp.jeton(sub text, debut timestamptz, emis timestamptz default null) returns void
language plpgsql as $$
begin
  perform set_config('request.jwt.claims', (jsonb_build_object('sub', sub, 'role', 'authenticated',
      'iat', extract(epoch from coalesce(emis, now()))::bigint)
    || case when debut is null then '{}'::jsonb
            else jsonb_build_object('amr', jsonb_build_array(jsonb_build_object('method', 'password',
                   'timestamp', extract(epoch from debut)::bigint))) end)::text, true);
end $$;
-- Éléments rattachés à la fiche de A, pour vérifier que chaque règle « par identité » exige autorise_courant()
insert into reponses_checklist (fiche_id, item_id, valeur) values ('40000000-0000-0000-0000-0000000000a1','CHK-T1','OK');
insert into historique_fiches (fiche_id, action) values ('40000000-0000-0000-0000-0000000000a1','statut');
insert into refus_sync (consultant_id, table_nom, cle, motif) values ('00000000-0000-0000-0000-0000000000a1','fiches','cle-test','motif test');
insert into storage.objects (bucket_id, name) values ('photos','fiches/40000000-0000-0000-0000-0000000000a1/p1.jpg');

-- Rôle principal, rétrocompatibilité, contrainte des rôles (en superutilisateur)
do $$
begin
  if (select role from profils where id='00000000-0000-0000-0000-0000000000f1') is distinct from 'superviseur'
    then raise exception 'ECHEC: rôle principal'; end if;
  if (select role from profils where id='00000000-0000-0000-0000-0000000000e1') is distinct from 'technicien'
    then raise exception 'ECHEC: rôle principal (technicien inséré en roles seulement)'; end if;
  if (select roles from profils where id='00000000-0000-0000-0000-0000000000a1') is distinct from '{consultant}'::text[]
     or (select role from profils where id='00000000-0000-0000-0000-0000000000a1') is distinct from 'consultant'
    then raise exception 'ECHEC: rétrocompatibilité'; end if;
  update profils set roles = '{technicien,consultant}' where id='00000000-0000-0000-0000-0000000000e1';
  if (select role from profils where id='00000000-0000-0000-0000-0000000000e1') is distinct from 'consultant'
    then raise exception 'ECHEC: rôle principal après modification des rôles'; end if;
  update profils set roles = '{technicien}' where id='00000000-0000-0000-0000-0000000000e1';
  begin
    update profils set roles = '{technicien,chef}' where id='00000000-0000-0000-0000-0000000000e1';
    raise exception 'ECHEC: rôle inconnu accepté';
  exception when check_violation then null; end;
  -- Modifier role seul (éditeur de tables du tableau de bord) est refusé avec un message, jamais ignoré en silence
  begin
    update profils set role = 'consultant' where id='00000000-0000-0000-0000-0000000000d1';
    raise exception 'ECHEC: modification de role seul acceptée';
  exception when check_violation then
    if sqlerrm <> 'Modifiez la colonne roles, pas role.' then raise exception 'ECHEC: message de refus de role seul (%)', sqlerrm; end if;
  end;
  if (select role from profils where id='00000000-0000-0000-0000-0000000000d1') is distinct from 'admin'
    then raise exception 'ECHEC: admin rétrogradé par une modification de role seul'; end if;
  update profils set roles = '{consultant}' where id='00000000-0000-0000-0000-0000000000d1';
  if (select role from profils where id='00000000-0000-0000-0000-0000000000d1') is distinct from 'consultant'
    then raise exception 'ECHEC: role non recalculé après modification de roles'; end if;
  update profils set roles = '{admin}' where id='00000000-0000-0000-0000-0000000000d1';
end $$;

-- Rétrocompatibilité : A (consultant) voit et modifie toujours sa fiche et ce qui s'y rattache
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
do $$
declare n int;
begin
  if role_courant() is distinct from 'consultant' then raise exception 'ECHEC: rétrocompatibilité (role_courant = %)', role_courant(); end if;
  select count(*) into n from fiches where id='40000000-0000-0000-0000-0000000000a1';
  if n <> 1 then raise exception 'ECHEC: rétrocompatibilité (A voit % fiche)', n; end if;
  if (select count(*) from reponses_checklist) <> 1 then raise exception 'ECHEC: rétrocompatibilité (réponses)'; end if;
  if (select count(*) from historique_fiches) <> 1 then raise exception 'ECHEC: rétrocompatibilité (historique)'; end if;
  if (select count(*) from refus_sync) <> 1 then raise exception 'ECHEC: rétrocompatibilité (refus)'; end if;
  if (select count(*) from storage.objects) <> 1 then raise exception 'ECHEC: rétrocompatibilité (photos stockées)'; end if;
end $$;

-- Début de session : plus petit horodatage de la revendication amr du jeton (GoTrue le garde aux rafraîchissements)
reset role;
do $$ begin
  perform pg_temp.jeton('00000000-0000-0000-0000-0000000000a1', now() - interval '2 hours', now());
  -- deux méthodes (mot de passe, puis vérification en deux étapes) : la plus ancienne compte
  perform set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr}',
    (current_setting('request.jwt.claims')::jsonb->'amr') || jsonb_build_array(jsonb_build_object('method','totp','timestamp', extract(epoch from now())::bigint)))::text, true);
  if debut_session() is distinct from to_timestamp(extract(epoch from now() - interval '2 hours')::bigint)
    then raise exception 'ECHEC: début de session (%)', debut_session(); end if;
  -- amr absent ou mal formé : null, jamais d'erreur (sinon un compte actif serait bloqué)
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1"}', true);
  if debut_session() is not null then raise exception 'ECHEC: début de session sans amr'; end if;
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","amr":"password"}', true);
  if debut_session() is not null then raise exception 'ECHEC: début de session (amr non tableau)'; end if;
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","amr":[{"method":"password","timestamp":"hier"},{"method":"x"}]}', true);
  if debut_session() is not null then raise exception 'ECHEC: début de session (horodatage non numérique)'; end if;
  if has_function_privilege('anon', 'debut_session()', 'execute') then raise exception 'ECHEC: debut_session exécutable par anon'; end if;
end $$;

-- (d) Compte actif sans revoque_le (Chaker, Yousri) : accepté avec ou sans amr, même mal formé
set local role authenticated;
do $$ begin
  perform pg_temp.jeton('00000000-0000-0000-0000-0000000000a1', null);
  if role_courant() is distinct from 'consultant' or (select count(*) from fiches) <> 1
    then raise exception 'ECHEC: (d) compte actif sans amr'; end if;
  perform pg_temp.jeton('00000000-0000-0000-0000-0000000000a1', now() - interval '30 days');
  if role_courant() is distinct from 'consultant' or (select count(*) from fiches) <> 1
    then raise exception 'ECHEC: (d) compte actif avec amr'; end if;
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated","amr":[{"timestamp":"hier"}]}', true);
  if role_courant() is distinct from 'consultant' then raise exception 'ECHEC: (d) compte actif avec amr mal formé'; end if;
  perform pg_temp.jeton('00000000-0000-0000-0000-0000000000d1', null);
  if not a_role('admin') then raise exception 'ECHEC: (d) admin actif sans amr'; end if;
end $$;

-- Grâce : A désactivé depuis 6 jours. (c) La session ouverte AVANT la désactivation peut encore envoyer sa fiche.
reset role;
update profils set actif = false where id='00000000-0000-0000-0000-0000000000a1';
do $$ begin
  if (select desactive_le from profils where id='00000000-0000-0000-0000-0000000000a1') is distinct from now()
    then raise exception 'ECHEC: désactivation non datée'; end if;
end $$;
update profils set desactive_le = now() - interval '6 days' where id='00000000-0000-0000-0000-0000000000a1';
set local role authenticated;
do $$
declare n int;
begin
  perform pg_temp.jeton('00000000-0000-0000-0000-0000000000a1', now() - interval '10 days');
  update fiches set systeme = '{"envoi":"grace"}' where id='40000000-0000-0000-0000-0000000000a1';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'ECHEC: grâce (mise à jour de % ligne à 6 jours)', n; end if;
  update reponses_checklist set commentaire = 'grâce' where fiche_id='40000000-0000-0000-0000-0000000000a1';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'ECHEC: grâce (réponse non modifiable à 6 jours)'; end if;
  insert into storage.objects (bucket_id, name) values ('photos','fiches/40000000-0000-0000-0000-0000000000a1/p2.jpg');
  update refus_sync set motif = 'grâce';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'ECHEC: grâce (refus non modifiable à 6 jours)'; end if;
  if role_courant() is distinct from 'consultant' then raise exception 'ECHEC: grâce (role_courant = %)', role_courant(); end if;
  if a_role('consultant') then raise exception 'ECHEC: grâce (a_role vrai pour un compte désactivé)'; end if;
end $$;

-- (c) Une session ouverte APRÈS la désactivation (nouvelle connexion, même pendant les 7 jours) n'a plus rien ;
-- sans amr non plus. Seule la lecture de son propre profil reste.
do $$
declare n int; debut timestamptz;
begin
  foreach debut in array array[now() - interval '1 day', now() + interval '1 minute', null] loop
    perform pg_temp.jeton('00000000-0000-0000-0000-0000000000a1', debut);
    if role_courant() is not null then raise exception 'ECHEC: grâce, session ouverte après la désactivation (début %, role_courant = %)', debut, role_courant(); end if;
    if (select count(*) from fiches) <> 0 then raise exception 'ECHEC: grâce, fiche visible (début %)', debut; end if;
    update fiches set systeme = '{"envoi":"nouvelle connexion"}' where id='40000000-0000-0000-0000-0000000000a1';
    get diagnostics n = row_count;
    if n <> 0 then raise exception 'ECHEC: grâce, fiche modifiée par une session ouverte après la désactivation (début %)', debut; end if;
    if (select count(*) from dab) <> 0 then raise exception 'ECHEC: grâce, DAB visibles (début %)', debut; end if;
    begin
      insert into fiches (dab_id, consultant_id, statut) values ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1','brouillon');
      raise exception 'ECHEC: grâce, fiche créée par une session ouverte après la désactivation (début %)', debut;
    exception when insufficient_privilege then null; end;
    if (select count(*) from profils) <> 1 then raise exception 'ECHEC: profil propre illisible (début %)', debut; end if;
  end loop;
end $$;

-- (e) Au-delà de 7 jours : plus rien, même pour la session ouverte avant la désactivation
reset role;
update profils set desactive_le = now() - interval '8 days' where id='00000000-0000-0000-0000-0000000000a1';
set local role authenticated;
do $$
declare n int;
begin
  perform pg_temp.jeton('00000000-0000-0000-0000-0000000000a1', now() - interval '10 days');
  update fiches set systeme = '{"envoi":"trop tard"}' where id='40000000-0000-0000-0000-0000000000a1';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ECHEC: grâce (mise à jour de % ligne à 8 jours)', n; end if;
  if (select count(*) from fiches) <> 0 then raise exception 'ECHEC: grâce (fiche visible à 8 jours)'; end if;
  if (select count(*) from reponses_checklist) <> 0 then raise exception 'ECHEC: grâce (réponses visibles à 8 jours)'; end if;
  update reponses_checklist set commentaire = 'trop tard';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ECHEC: grâce (réponse modifiée à 8 jours)'; end if;
  if (select count(*) from historique_fiches) <> 0 then raise exception 'ECHEC: grâce (historique visible à 8 jours)'; end if;
  if (select count(*) from refus_sync) <> 0 then raise exception 'ECHEC: grâce (refus visibles à 8 jours)'; end if;
  begin
    insert into refus_sync (table_nom, cle, motif) values ('fiches','autre','trop tard');
    raise exception 'ECHEC: grâce (refus déclaré à 8 jours)';
  exception when insufficient_privilege then null; end;
  update refus_sync set motif = 'trop tard';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ECHEC: grâce (refus modifié à 8 jours)'; end if;
  delete from refus_sync;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ECHEC: grâce (refus retiré à 8 jours)'; end if;
  if (select count(*) from storage.objects) <> 0 then raise exception 'ECHEC: grâce (photo stockée visible à 8 jours)'; end if;
  begin
    insert into storage.objects (bucket_id, name) values ('photos','fiches/40000000-0000-0000-0000-0000000000a1/p3.jpg');
    raise exception 'ECHEC: grâce (photo déposée à 8 jours)';
  exception when insufficient_privilege then null; end;
  if role_courant() is not null then raise exception 'ECHEC: grâce (role_courant = % à 8 jours)', role_courant(); end if;
  if (select count(*) from profils) <> 1 then raise exception 'ECHEC: profil propre illisible pour un compte désactivé'; end if;
end $$;

-- Réactivation : la date de désactivation s'efface
reset role;
update profils set actif = true where id='00000000-0000-0000-0000-0000000000a1';
do $$ begin
  if (select desactive_le from profils where id='00000000-0000-0000-0000-0000000000a1') is not null
    then raise exception 'ECHEC: réactivation (desactive_le gardé)'; end if;
end $$;

-- Grâce admin : un admin désactivé depuis 1 jour n'a plus aucun rôle, même dans la session ouverte avant
update profils set actif = false where id='00000000-0000-0000-0000-0000000000d1';
update profils set desactive_le = now() - interval '1 day' where id='00000000-0000-0000-0000-0000000000d1';
set local role authenticated;
do $$
declare n int;
begin
  perform pg_temp.jeton('00000000-0000-0000-0000-0000000000d1', now() - interval '3 days');
  if role_courant() is not null then raise exception 'ECHEC: grâce admin (role_courant = %)', role_courant(); end if;
  if a_role('admin') then raise exception 'ECHEC: grâce admin (a_role)'; end if;
  update fiches set statut = 'validee' where id='40000000-0000-0000-0000-0000000000b1';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ECHEC: grâce admin (validation pendant le délai)'; end if;
  if (select count(*) from profils) <> 1 then raise exception 'ECHEC: grâce admin (voit % profils)', (select count(*) from profils); end if;
end $$;

-- La date de coupure est celle de la base, quelle que soit la valeur envoyée (horloge de la fonction serveur ignorée)
reset role;
update profils set revoque_le = '2000-01-01' where id='00000000-0000-0000-0000-0000000000b1';
do $$ begin
  if (select revoque_le from profils where id='00000000-0000-0000-0000-0000000000b1') is distinct from now()
    then raise exception 'ECHEC: revoque_le non pris à l''horloge de la base (%)', (select revoque_le from profils where id='00000000-0000-0000-0000-0000000000b1'); end if;
end $$;
update profils set revoque_le = null where id='00000000-0000-0000-0000-0000000000b1';

-- Tablette perdue (sessions coupées, compte inactif) puis Réactiver
update profils set actif = false, revoque_le = now() where id='00000000-0000-0000-0000-0000000000a1';
update profils set actif = true where id='00000000-0000-0000-0000-0000000000a1';
set local role authenticated;
-- (a) La session de la tablette perdue, ouverte avant la coupure, reste refusée après la réactivation, même avec un
-- jeton neuf (iat postérieur : c'est ce que donne un rafraîchissement) ; sans amr aussi.
do $$ begin
  perform pg_temp.jeton('00000000-0000-0000-0000-0000000000a1', now() - interval '1 hour', now() + interval '1 minute');
  if (select count(*) from fiches) <> 0 then raise exception 'ECHEC: (a) révocation (fiche visible, session antérieure, jeton neuf)'; end if;
  if role_courant() is not null then raise exception 'ECHEC: (a) révocation (role_courant = %)', role_courant(); end if;
  if a_role('consultant') then raise exception 'ECHEC: (a) révocation (a_role)'; end if;
  if (select count(*) from dab) <> 0 then raise exception 'ECHEC: (a) révocation (DAB visibles)'; end if;
  if (select count(*) from profils) <> 1 then raise exception 'ECHEC: (a) révocation (profil propre illisible)'; end if;
  perform pg_temp.jeton('00000000-0000-0000-0000-0000000000a1', null, now() + interval '1 minute');
  if (select count(*) from fiches) <> 0 then raise exception 'ECHEC: (a) révocation (fiche visible avec un jeton sans amr)'; end if;
end $$;
-- (b) Une session ouverte après la coupure (nouvelle connexion avec le mot de passe) est acceptée
do $$ begin
  perform pg_temp.jeton('00000000-0000-0000-0000-0000000000a1', now() + interval '1 minute');
  if (select count(*) from fiches where id='40000000-0000-0000-0000-0000000000a1') <> 1
    then raise exception 'ECHEC: (b) révocation (fiche invisible avec une session postérieure)'; end if;
  if role_courant() is distinct from 'consultant' then raise exception 'ECHEC: (b) révocation (role_courant = %)', role_courant(); end if;
end $$;

-- a_role : rôles cumulés
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000f1","role":"authenticated"}';
do $$ begin
  if not a_role('magasinier') or not a_role('superviseur') then raise exception 'ECHEC: a_role (magasinier-superviseur)'; end if;
  if a_role('admin') then raise exception 'ECHEC: a_role (admin pour magasinier-superviseur)'; end if;
  if role_courant() is distinct from 'superviseur' then raise exception 'ECHEC: a_role (role_courant = %)', role_courant(); end if;
end $$;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
do $$ begin
  if a_role('magasinier') then raise exception 'ECHEC: a_role (magasinier pour le superviseur)'; end if;
  if not a_role('superviseur') then raise exception 'ECHEC: a_role (superviseur)'; end if;
end $$;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000e1","role":"authenticated"}';
do $$ begin
  if role_courant() is distinct from 'technicien' then raise exception 'ECHEC: technicien (role_courant = %)', role_courant(); end if;
end $$;
-- Lecture seule : voit les fiches, leurs lignes filles, l'historique et les photos ; n'écrit rien
reset role;
set local request.jwt.claims = '{}';
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a9','lecture@test.local');
insert into profils (id, nom, roles) values ('00000000-0000-0000-0000-0000000000a9','Direction','{lecture}');
insert into etats_modules (fiche_id, module, etat) values ('40000000-0000-0000-0000-0000000000b1','PC','Bon');
insert into pieces_a_prevoir (id, fiche_id, module, pn_libre, quantite) values ('50000000-0000-0000-0000-0000000000b1','40000000-0000-0000-0000-0000000000b1','PC','Clavier',1);
insert into photos (id, fiche_id, cible, storage_path, prise_tablette_at) values ('60000000-0000-0000-0000-0000000000b1','40000000-0000-0000-0000-0000000000b1','facade','fiches/40000000-0000-0000-0000-0000000000b1/f.jpg', now());
insert into storage.objects (bucket_id, name) values ('photos','fiches/40000000-0000-0000-0000-0000000000b1/f.jpg');
insert into historique_fiches (fiche_id, action) values ('40000000-0000-0000-0000-0000000000b1','statut');
set local role authenticated;
do $$
declare n int;
begin
  perform pg_temp.jeton('00000000-0000-0000-0000-0000000000a9', now() - interval '1 hour');
  if role_courant() is distinct from 'lecture' then raise exception 'ECHEC: lecture (role_courant = %)', role_courant(); end if;
  -- Tout voir
  if (select count(*) from fiches) <> 2 then raise exception 'ECHEC: lecture voit % fiches sur 2', (select count(*) from fiches); end if;
  if (select count(*) from v_fiches_signaux) <> 2 then raise exception 'ECHEC: lecture (signaux des fiches)'; end if;
  if (select count(*) from reponses_checklist) <> 1 then raise exception 'ECHEC: lecture (réponses)'; end if;
  if (select count(*) from etats_modules) <> 1 then raise exception 'ECHEC: lecture (états des modules)'; end if;
  if (select count(*) from pieces_a_prevoir) <> 1 then raise exception 'ECHEC: lecture (pièces à prévoir)'; end if;
  if (select count(*) from photos) <> 1 then raise exception 'ECHEC: lecture (photos)'; end if;
  if (select count(*) from historique_fiches where fiche_id = '40000000-0000-0000-0000-0000000000b1') <> 1 then raise exception 'ECHEC: lecture (historique)'; end if;
  if not exists (select 1 from storage.objects where name = 'fiches/40000000-0000-0000-0000-0000000000b1/f.jpg')
    then raise exception 'ECHEC: lecture (photo stockée)'; end if;
  if (select count(*) from dab) <> 1 then raise exception 'ECHEC: lecture (DAB)'; end if;
  -- Ne rien modifier
  update fiches set statut = 'validee';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ECHEC: lecture modifie % fiches', n; end if;
  delete from fiches;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ECHEC: lecture supprime % fiches', n; end if;
  begin
    insert into fiches (dab_id, consultant_id, statut) values ('30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a9','brouillon');
    raise exception 'ECHEC: lecture crée une fiche';
  exception when insufficient_privilege then null; end;
  update reponses_checklist set commentaire = 'lecture';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ECHEC: lecture modifie une réponse'; end if;
  update etats_modules set etat = 'Use';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ECHEC: lecture modifie un état de module'; end if;
  delete from pieces_a_prevoir;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ECHEC: lecture supprime une pièce à prévoir'; end if;
  begin
    insert into photos (id, fiche_id, cible, storage_path, prise_tablette_at) values (gen_random_uuid(),'40000000-0000-0000-0000-0000000000b1','x','fiches/x/y.jpg', now());
    raise exception 'ECHEC: lecture ajoute une photo';
  exception when insufficient_privilege then null; end;
  begin
    insert into historique_fiches (fiche_id, action) values ('40000000-0000-0000-0000-0000000000b1','statut');
    raise exception 'ECHEC: lecture écrit l''historique';
  exception when insufficient_privilege then null; end;
  begin
    insert into storage.objects (bucket_id, name) values ('photos','fiches/40000000-0000-0000-0000-0000000000b1/g.jpg');
    raise exception 'ECHEC: lecture dépose une photo';
  exception when insufficient_privilege then null; end;
  update storage.objects set name = name || '.bak';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ECHEC: lecture remplace une photo stockée'; end if;
  delete from storage.objects;
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ECHEC: lecture supprime une photo stockée'; end if;
  update dab set modele = 'lecture';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ECHEC: lecture modifie un DAB'; end if;
  begin
    insert into dab (code, site_id, ville, origine, cree_par) values ('L-1','20000000-0000-0000-0000-000000000001','Brazzaville','nouveau_a_verifier','00000000-0000-0000-0000-0000000000a9');
    raise exception 'ECHEC: lecture ajoute un DAB';
  exception when insufficient_privilege then null; end;
  update profils set nom = 'Lecture modifiée';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ECHEC: lecture modifie un profil'; end if;
  begin
    perform renvoyer_fiche('40000000-0000-0000-0000-0000000000b1', 'motif');
    raise exception 'ECHEC: lecture renvoie une fiche';
  exception when insufficient_privilege then null; end;
  begin
    perform valider_fiche('40000000-0000-0000-0000-0000000000b1', false);
    raise exception 'ECHEC: lecture valide une fiche';
  exception when insufficient_privilege then null; end;
end $$;
-- Lecture désactivée : plus rien, tout de suite (pas de délai de grâce pour la lecture)
reset role;
set local request.jwt.claims = '{}';
update profils set actif = false where id = '00000000-0000-0000-0000-0000000000a9';
set local role authenticated;
do $$ begin
  perform pg_temp.jeton('00000000-0000-0000-0000-0000000000a9', now() - interval '1 day');
  if (select count(*) from fiches) <> 0 or (select count(*) from photos) <> 0 or (select count(*) from historique_fiches) <> 0
     or exists (select 1 from storage.objects) then raise exception 'ECHEC: lecture désactivée voit encore des fiches'; end if;
end $$;
rollback;
