-- Reprises (0027) : portée du relevé, travail d'un préventif transformé en appel.
begin;
\i 00_jeu.sql
create function pg_temp.je_suis(s text) returns void language plpgsql as $$ begin
  perform set_config('request.jwt.claims', json_build_object('sub', '00000000-0000-0000-0000-0000000000' || s, 'role', 'authenticated', 'amr', json_build_array(json_build_object('timestamp', extract(epoch from now())::bigint)))::text, true); end $$;
create function pg_temp.vrai(ok boolean, quoi text) returns void language plpgsql as $$ begin if ok is not true then raise exception 'ECHEC : %', quoi; end if; end $$;
create function pg_temp.refuse(req text, quoi text) returns void language plpgsql as $$ begin
  begin execute req; exception when others then return; end; raise exception 'ECHEC, aurait dû être refusé : %', quoi; end $$;
select pg_temp.vrai((select bool_and(releve) from dab), 'les DAB d''avant restent dans la tournée');
set local role authenticated;
-- La tournée du relevé ne reçoit que les DAB ajoutés par le consultant
select pg_temp.je_suis('d1');
select pg_temp.vrai((select etat = 'ok' from importer('dab', '[{"banque":"TST","ville":"Dolisie","agence":"Gare"}]', false)), 'import');
select pg_temp.vrai((select not releve from dab where ville = 'Dolisie'), 'DAB importé hors de la tournée du relevé');
select pg_temp.je_suis('a1');
insert into dab (id, code, site_id, origine, cree_par, ville) values ('30000000-0000-0000-0000-0000000000a9', 'TST-BZV-NEUF-1', '20000000-0000-0000-0000-000000000001', 'nouveau_a_verifier', auth.uid(), 'Brazzaville');
select pg_temp.vrai((select releve from dab where code = 'TST-BZV-NEUF-1'), 'DAB du consultant dans sa tournée');
-- Fusion : si le doublon était dans la tournée, le DAB gardé y entre
select pg_temp.je_suis('d1');
select fusionner_dab((select id from dab where ville = 'Dolisie'), '30000000-0000-0000-0000-0000000000a9');
select pg_temp.vrai((select releve from dab where ville = 'Dolisie'), 'le DAB gardé reprend la tournée');
-- Travail à planifier : reste jusqu'à l'appel, revient si l'appel est annulé, fini quand l'appel est clôturé
reset role; insert into travaux (id, dab_id, libelle, origine) values ('70000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'Ventilateur bruyant', 'essai:1'); set local role authenticated;
select pg_temp.je_suis('a1'); select pg_temp.refuse($$select appel_pour_travail('70000000-0000-0000-0000-000000000001','{"id":"50000000-0000-0000-0000-000000000001","symptome":"ecran"}')$$, 'consultant');
select pg_temp.je_suis('c1');
select pg_temp.refuse($$select appel_pour_travail('70000000-0000-0000-0000-0000000000ff','{"id":"50000000-0000-0000-0000-000000000001","symptome":"ecran"}')$$, 'travail inconnu');
select appel_pour_travail('70000000-0000-0000-0000-000000000001', '{"id":"50000000-0000-0000-0000-000000000001","symptome":"ecran","source":"constat"}');
select appel_pour_travail('70000000-0000-0000-0000-000000000001', '{"id":"50000000-0000-0000-0000-000000000001","symptome":"ecran","source":"constat"}');
select pg_temp.vrai((select dab_id = '30000000-0000-0000-0000-000000000001' from appels) and (select appel_id is not null and statut = 'a_faire' from travaux where origine = 'essai:1'), 'appel lié, une seule fois');
select pg_temp.refuse($$select appel_pour_travail('70000000-0000-0000-0000-000000000001','{"id":"50000000-0000-0000-0000-000000000002","symptome":"ecran"}')$$, 'second appel pour le même travail');
select terminer_appel('50000000-0000-0000-0000-000000000001', 'sans_suite', 'essai');
select pg_temp.vrai((select travail_a_planifier(t) from travaux t where origine = 'essai:1'), 'appel sans suite : le travail revient');
select appel_pour_travail('70000000-0000-0000-0000-000000000001', '{"id":"50000000-0000-0000-0000-000000000003","symptome":"ecran"}');
select terminer_appel('50000000-0000-0000-0000-000000000003', 'resolu_distance', 'essai');
select pg_temp.vrai((select statut = 'fait' and clos_at is not null from travaux where origine = 'essai:1'), 'appel résolu : travail fait');
-- Fusion d'appels : le travail suit l'appel gardé et se termine avec lui
reset role; insert into travaux (id, dab_id, libelle, origine) values ('70000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 'Courroie', 'essai:2'); set local role authenticated;
select appel_pour_travail('70000000-0000-0000-0000-000000000002', '{"id":"50000000-0000-0000-0000-000000000011","symptome":"ecran"}');
select creer_appel('{"id":"50000000-0000-0000-0000-000000000012","dab_id":"30000000-0000-0000-0000-000000000001","symptome":"ecran"}');
select fusionner_appels('50000000-0000-0000-0000-000000000012', '50000000-0000-0000-0000-000000000011');
select pg_temp.vrai((select appel_id = '50000000-0000-0000-0000-000000000012' and not travail_a_planifier(t) from travaux t where origine = 'essai:2'), 'doublon fusionné : le travail suit l''appel gardé');
-- Hors GBM puis fiche corrigée : le travail se termine quand même
reset role; update appels set statut = 'hors_gbm' where id = '50000000-0000-0000-0000-000000000012';
select pg_temp.vrai((select travail_a_planifier(t) from travaux t where origine = 'essai:2'), 'Hors GBM : visible dans la liste');
update appels set statut = 'cloture' where id = '50000000-0000-0000-0000-000000000012'; select pg_temp.vrai((select statut = 'fait' from travaux where origine = 'essai:2'), 'puis clôturé : fait'); set local role authenticated;
-- Fiches supprimées : la preuve ne va qu'à un compte en règle
reset role; insert into fiches_supprimees (id) values ('90000000-0000-0000-0000-000000000001'); set local role authenticated; select pg_temp.je_suis('a1');
select pg_temp.vrai((select array_agg(x) = '{90000000-0000-0000-0000-000000000001}' from fiches_supprimees_parmi('{90000000-0000-0000-0000-000000000001,90000000-0000-0000-0000-000000000002}') x), 'supprimée prouvée, l''autre non');
-- DAB ajouté pendant les 7 jours de grâce : dans la tournée
reset role; update profils set actif = false where id = '00000000-0000-0000-0000-0000000000a1'; update profils set desactive_le = now() + interval '1 minute' where id = '00000000-0000-0000-0000-0000000000a1'; set local role authenticated;
insert into dab (code, site_id, origine, cree_par, ville) values ('TST-BZV-GRACE-1', '20000000-0000-0000-0000-000000000001', 'nouveau_a_verifier', auth.uid(), 'Brazzaville');
reset role; select pg_temp.vrai((select releve from dab where code = 'TST-BZV-GRACE-1'), 'DAB du délai de grâce');
update profils set revoque_le = now() + interval '1 minute' where id = '00000000-0000-0000-0000-0000000000a1'; set local role authenticated;
select set_config('request.jwt.claims', jsonb_set(current_setting('request.jwt.claims')::jsonb, '{amr,0,timestamp}', to_jsonb(extract(epoch from now())::bigint - 3600))::text, true); -- session ouverte une heure avant la coupure
select pg_temp.vrai((select count(*) = 0 from fiches_supprimees_parmi('{90000000-0000-0000-0000-000000000001}')), 'compte coupé : aucune preuve, donc rien n''est retiré');
-- Import : réimporter un fichier ne crée pas de doublon ; une ligne fausse n'arrête pas les autres
select pg_temp.je_suis('d1');
create function pg_temp.imp(t text, l jsonb, s boolean) returns text language sql as $$ select string_agg(etat, ',' order by ligne) from importer(t, l, s) $$;
select pg_temp.vrai(pg_temp.imp('dab', l, false) = 'ok,ok,ok,ok' and pg_temp.imp('dab', l, false) = 'existe,existe,existe,existe', 'réimport sans doublon') from (select '[{"banque":"TST","ville":"Oyo","agence":"Marché","identifiant_banque":"ATM001"},{"banque":"TST","ville":"Oyo","agence":"Marché"},{"banque":"TST","ville":"Oyo","agence":"Marché"},{"banque":"TST","ville":"Oyo","agence":"Port","code":"X-99"}]'::jsonb l) x;
select pg_temp.vrai((select message ~ 'X-98.*remplacé' from importer('dab', '[{"banque":"TST","ville":"Oyo","agence":"Gare","code":"X-98","numero_serie":"G1"}]', true)), 'code du fichier remplacé, et dit');
select pg_temp.vrai((select message ~ 'doublon possible' from importer('dab', '[{"banque":"TST","ville":"Oyo","agence":"Marché","numero_serie":"NOUVEAU"}]', true)), 'doublon possible signalé');
select pg_temp.vrai((select etat = 'erreur' and message ~ 'nécessaires' from importer('dab', '[{"banque":"TST","ville":"Oyo"}]', true)), 'agence vide : message en français');
insert into articles (pn, designation, categorie, serialise) values ('RUB','Ruban','consommable',false);
select pg_temp.vrai(pg_temp.imp('stock', '[{"pn":"RUB","quantite":"99999999999"},{"pn":"RUB","quantite":"5"}]', false) = 'erreur,ok', 'nombre trop grand : seule sa ligne échoue');
select pg_temp.vrai((select message from importer('stock', '[{"pn":"RUB","quantite":"5"},{"pn":"RUB","quantite":"7"}]', true) where ligne = 2) = 'Magasin : 5 devient 12', 'aperçu juste pour une référence en double');
select importer('stock', '[{"pn":"RUB","quantite":"5"},{"pn":"RUB","quantite":"7"}]', false); select pg_temp.vrai((select quantite = 12 from stock_quantites where pn = 'RUB'), 'import égal à l''aperçu');
-- Reconnaître sans écarter une vraie machine. Pour chaque cas : l'aperçu annonce ce que l'import fait.
create function pg_temp.deux(l jsonb, attendu text, quoi text) returns void language plpgsql as $$ declare a text; r text; begin
  a := pg_temp.imp('dab', l, true); r := pg_temp.imp('dab', l, false); if a is distinct from attendu or r is distinct from attendu then raise exception 'ECHEC % : aperçu %, import %, attendu %', quoi, a, r, attendu; end if; end $$;
select pg_temp.deux('[{"banque":"TST","ville":"Ewo","agence":"Centre","marque":"Wincor"}]', 'ok', 'premier');
select pg_temp.deux('[{"banque":"TST","ville":"Ewo","agence":"Centre","marque":"GRG","modele":"H68N"}]', 'ok', 'autre marque : nouvelle machine');
select pg_temp.deux('[{"banque":"TST","ville":"Ewo","agence":"Centre","marque":"GRG","modele":"H68N"},{"banque":"TST","ville":"Ewo","agence":"Centre","marque":"Wincor"},{"banque":"TST","ville":"Ewo","agence":"Centre"}]', 'existe,existe,ok', 'réimport dans un autre ordre, plus une machine sans marque');
select pg_temp.deux('[{"banque":"TST","ville":"Ewo","agence":"Centre"},{"banque":"TST","ville":"Ewo","agence":"Centre","marque":"Wincor"}]', 'existe,existe', 'la ligne sans marque ne prend pas la place du Wincor');
select pg_temp.deux('[{"banque":"TST","ville":"Makoua","agence":"A","identifiant_banque":"N/A"},{"banque":"TST","ville":"Gamboma","agence":"B","identifiant_banque":"n/a","numero_serie":"X"},{"banque":"TST","ville":"Nkayi","agence":"C","identifiant_banque":"0"}]', 'ok,ok,ok', 'valeurs de remplissage ignorées');
select pg_temp.vrai((select bool_and(identifiant_banque is null and numero_serie is null) from dab where ville in ('Makoua','Gamboma','Nkayi')), 'valeurs de remplissage non gardées');
select pg_temp.deux('[{"banque":"TST","ville":"Boko","agence":"A","identifiant_banque":"T77","numero_serie":"S1"},{"banque":"TST","ville":"Boko","agence":"B","identifiant_banque":"t-77"}]', 'ok,erreur', 'identifiant répété dans le fichier');
select pg_temp.deux('[{"banque":"TST","ville":"Boko","agence":"A","identifiant_banque":"T77","numero_serie":"S2"}]', 'erreur', 'même identifiant, autre numéro de série');
select pg_temp.vrai((select message ~ 'S1' from importer('dab', '[{"banque":"TST","ville":"Boko","agence":"A","identifiant_banque":"T77","numero_serie":"S2"}]', true)), 'l''écart est dit');
select pg_temp.vrai((select message ~ 'doublon possible' from importer('dab', '[{"banque":"TST","ville":"Djambala","agence":"A"},{"banque":"TST","ville":"Djambala","agence":"A"}]', true) where ligne = 2), 'doublon possible dans le même fichier, dès l''aperçu');
select pg_temp.deux('[{"banque":"TST","ville":"Sibiti","agence":"Z","code":"TST-SBT-Z-1"},{"banque":"TST","ville":"Sibiti","agence":"Z","code":"TST-SBT-Z-10"},{"banque":"TST","ville":"Sibiti","agence":"Z","code":"TST-SBT-Z-2"}]', 'ok,ok,ok', 'un code attribué pendant l''import ne prend pas la ligne suivante');
-- « Reprendre » plus ancien qu'une attente posée par le bureau : dit, pas ignoré
select pg_temp.je_suis('c1'); select creer_appel('{"id":"50000000-0000-0000-0000-000000000020","dab_id":"30000000-0000-0000-0000-000000000001","symptome":"ecran"}'); select mettre_en_attente('50000000-0000-0000-0000-000000000020', (select code from listes where type = 'attente' limit 1));
select pg_temp.refuse($$select reprendre_appel('50000000-0000-0000-0000-000000000020', now() - interval '3 minutes')$$, 'reprise sans effet passée sous silence');
-- même chose quand l'attente vient de la fiche d'un collègue
reset role; update appel_attentes set intervention_id = '60000000-0000-0000-0000-0000000000c0' where appel_id = '50000000-0000-0000-0000-000000000020'; insert into interventions (id, type, appel_id, dab_id, technicien_id, arrivee_at) values ('60000000-0000-0000-0000-0000000000c0', 'curatif', '50000000-0000-0000-0000-000000000020', '30000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000e1', now()); set local role authenticated;
select pg_temp.refuse($$select reprendre_appel('50000000-0000-0000-0000-000000000020', now() - interval '3 minutes')$$, 'attente d''un collègue passée sous silence');
-- Personne ne reçoit sa propre pièce, même avec les deux rôles (décision du 23/12/2026) ; un collègue le peut.
reset role;
insert into auth.users (id) values ('00000000-0000-0000-0000-0000000000f8'), ('00000000-0000-0000-0000-0000000000f9');
insert into profils (id, nom, roles) values ('00000000-0000-0000-0000-0000000000f8', 'Double rôle', '{technicien,magasinier}'), ('00000000-0000-0000-0000-0000000000f9', 'Magasin', '{magasinier}');
insert into articles (pn, designation, serialise) values ('DR-S', 'Module', true), ('DR-T', 'Module proche', true), ('DR-V', 'Vis', false);
insert into pieces_serie (pn, sn, statut, etat, technicien_id) values ('DR-S', 'DR1', 'a_retourner', 'defectueux', '00000000-0000-0000-0000-0000000000f8'), ('DR-S', 'DR2', 'chez_technicien', 'neuf', '00000000-0000-0000-0000-0000000000f8'), ('DR-S', 'DR3', 'a_retourner', 'defectueux', '00000000-0000-0000-0000-0000000000e1');
insert into stock_quantites (pn, technicien_id, quantite) values ('DR-V', '00000000-0000-0000-0000-0000000000f8', 5);
create function pg_temp.dit(req text, attendu text, quoi text) returns void language plpgsql as $$ begin
  begin execute req; exception when others then if sqlerrm like attendu then return; end if; raise exception 'ECHEC % : mauvais message « % »', quoi, sqlerrm; end; raise exception 'ECHEC, aurait dû être refusé : %', quoi; end $$;
set local role authenticated; select pg_temp.je_suis('f8');
select pg_temp.dit($$select retourner_piece(jsonb_build_object('operation', gen_random_uuid(), 'sn', 'DR1'))$$, '%une autre personne%', 'sa pièce défectueuse');
select pg_temp.dit($$select retourner_piece(jsonb_build_object('operation', gen_random_uuid(), 'piece_id', (select id from pieces_serie where sn = 'DR2'), 'etat', 'neuf'))$$, '%une autre personne%', 'sa pièce non utilisée');
select pg_temp.dit($$select retourner_piece(jsonb_build_object('operation', gen_random_uuid(), 'pn', 'DR-V', 'quantite', 2, 'technicien_id', auth.uid()))$$, '%une autre personne%', 'ses consommables');
select pg_temp.dit($$select retourner_piece(jsonb_build_object('operation', gen_random_uuid(), 'pn', 'DR-S', 'sn', 'DR9', 'technicien_id', auth.uid()))$$, '%une autre personne%', 'sa pièce inconnue');
select pg_temp.dit($$select retourner_piece(jsonb_build_object('operation', gen_random_uuid(), 'pn', 'DR-S', 'sn', 'DR9'))$$, '%qui rapporte%', 'pièce inconnue sans nom');
select pg_temp.dit($$select receptionner(jsonb_build_object('operation', gen_random_uuid(), 'origine', 'inventaire', 'pn', 'DR-S', 'sns', '["DR1"]'::jsonb, 'etat', 'defectueux'))$$, '%DR1%une autre personne%', 'sa pièce par l''inventaire');
-- Par l'écran « Entrée » : pièce pas encore déclarée, ou même numéro sous une autre référence
select pg_temp.dit($$select receptionner(jsonb_build_object('operation', gen_random_uuid(), 'pn', 'DR-S', 'sns', '["FUITE1"]'::jsonb, 'etat', 'defectueux'))$$, '%FUITE1%passez par « Retour »%', 'défectueuse inconnue par Entrée');
select pg_temp.dit($$select receptionner(jsonb_build_object('operation', gen_random_uuid(), 'origine', 'inventaire', 'pn', 'DR-T', 'sns', '["DR1"]'::jsonb, 'etat', 'defectueux'))$$, '%DR1%une autre personne%', 'sa pièce sous une autre référence');
select pg_temp.dit($$select retourner_piece(jsonb_build_object('operation', gen_random_uuid(), 'pn', 'DR-V', 'quantite', -7, 'technicien_id', '00000000-0000-0000-0000-0000000000e1'))$$, '%quantité%', 'quantité négative au retour');
select pg_temp.vrai(receptionner(jsonb_build_object('operation', gen_random_uuid(), 'pn', 'DR-S', 'sns', '["NEUF1"]'::jsonb)) = 1, 'livraison neuve toujours possible');
select pg_temp.vrai((select count(*) = 2 from pieces_serie where technicien_id = auth.uid()) and (select quantite = 5 from stock_quantites where pn = 'DR-V' and technicien_id = auth.uid()) and not exists (select 1 from pieces_serie where sn = 'DR9'), 'rien n''a bougé');
select pg_temp.vrai(retourner_piece(jsonb_build_object('operation', gen_random_uuid(), 'sn', 'DR3')) = 'retournee', 'la pièce d''un collègue');
select pg_temp.je_suis('f9');
select pg_temp.vrai(retourner_piece(jsonb_build_object('operation', gen_random_uuid(), 'sn', 'DR1')) = 'retournee', 'reçue par une autre personne');
select pg_temp.vrai(receptionner(jsonb_build_object('operation', gen_random_uuid(), 'origine', 'inventaire', 'pn', 'DR-S', 'sns', '["VIEUX1"]'::jsonb, 'etat', 'defectueux')) = 1, 'inventaire d''une défectueuse inconnue par la magasinière');
-- Aucune fréquence propre à une banque dans le code (dépôt public) : elle se règle dans « Banques et contrats »
reset role; insert into banques (code, nom) values ('BGFIX', 'Banque d''essai');
select pg_temp.vrai((select preventif = 'trimestriel' from contrats join banques b on b.id = banque_id where b.code = 'BGFIX'), 'même contrat par défaut pour toutes');
rollback;
