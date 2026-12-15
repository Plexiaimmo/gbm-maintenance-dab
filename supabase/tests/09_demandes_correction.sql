-- Autonome. Résultat attendu : TEST 0018 OK
begin;
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-0000000000a1','a@test.local'), ('00000000-0000-0000-0000-0000000000a2','b@test.local'), ('00000000-0000-0000-0000-0000000000d1','adm@test.local');
insert into profils (id, nom, role) values
 ('00000000-0000-0000-0000-0000000000a1','Consultant A','consultant'), ('00000000-0000-0000-0000-0000000000a2','Consultant B','consultant'), ('00000000-0000-0000-0000-0000000000d1','Admin','admin');
insert into banques (id, code, nom) values ('10000000-0000-0000-0000-000000000001','TST','Banque test');
insert into sites (id, banque_id, nom, ville) values ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','Agence test','Brazzaville');
insert into dab (id, code, site_id, marque, modele, numero_serie, ville, origine) values ('30000000-0000-0000-0000-000000000001','TST-001','20000000-0000-0000-0000-000000000001','Wincor','ProCash','S1','Brazzaville','reference');
insert into fiches (id, dab_id, consultant_id, statut, arrivee_at, identification) values
 ('40000000-0000-0000-0000-0000000000a1','30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1','validee', now(), '{}');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
do $$
declare n int;
begin
  -- le consultant demande la correction de SA fiche validée
  insert into demandes_fiche (id, fiche_id, motif) values ('50000000-0000-0000-0000-000000000001','40000000-0000-0000-0000-0000000000a1','Numéro de série à corriger');
  -- un motif vide est refusé
  begin insert into demandes_fiche (id, fiche_id, motif) values (gen_random_uuid(),'40000000-0000-0000-0000-0000000000a1','  '); raise exception 'ECHEC motif vide accepté';
  exception when check_violation then null; end;
  -- il ne peut pas modifier lui-même une fiche validée
  update fiches set identification = '{"x":1}' where id = '40000000-0000-0000-0000-0000000000a1';
  get diagnostics n = row_count;
  if n <> 0 then raise exception 'ECHEC le consultant a modifié une fiche validée'; end if;
  -- ni se faire passer pour un autre : la demande est toujours à son nom
  if (select consultant_id from demandes_fiche) <> '00000000-0000-0000-0000-0000000000a1' then raise exception 'ECHEC consultant_id'; end if;
end $$;
-- un autre consultant ne peut ni demander sur cette fiche, ni la lire
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
do $$
begin
  begin insert into demandes_fiche (id, fiche_id, motif) values (gen_random_uuid(),'40000000-0000-0000-0000-0000000000a1','Fiche d''un autre');
    raise exception 'ECHEC demande sur la fiche d''un autre';
  exception when insufficient_privilege then null; end;
  if (select count(*) from demandes_fiche) <> 0 then raise exception 'ECHEC lecture de la demande d''un autre'; end if;
end $$;
-- l'admin voit la demande et rouvre la fiche : elle devient « renvoyée » avec le motif, la demande est close
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
do $$
declare st text; mo text;
begin
  if (select count(*) from demandes_fiche where traitee_at is null) <> 1 then raise exception 'ECHEC admin ne voit pas la demande'; end if;
  perform renvoyer_fiche('40000000-0000-0000-0000-0000000000a1', 'Corrigez le numéro de série');
  select statut, motif_renvoi into st, mo from fiches where id='40000000-0000-0000-0000-0000000000a1';
  if st <> 'renvoyee' or mo <> 'Corrigez le numéro de série' then raise exception 'ECHEC réouverture: % %', st, mo; end if;
  if (select count(*) from demandes_fiche where traitee_at is null) <> 0 then raise exception 'ECHEC demande non close'; end if;
end $$;
-- le consultant peut de nouveau modifier sa fiche
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
do $$
declare n int;
begin
  update fiches set identification = '{"x":2}', statut = 'terminee' where id = '40000000-0000-0000-0000-0000000000a1';
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'ECHEC fiche renvoyée non modifiable'; end if;
end $$;
select 'TEST 0018 OK';
rollback;
