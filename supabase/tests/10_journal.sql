-- Journal des actions : alimenté par déclencheurs, lisible par l'admin seul, impossible à modifier
begin;
\i 00_jeu.sql

-- L'admin modifie un DAB : une ligne de journal, avec l'ancienne valeur
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
update dab set modele = 'ProCash 2250xe' where id = '30000000-0000-0000-0000-000000000001';
do $$
declare n int; j journal;
begin
  select count(*) into n from journal where objet = 'dab' and action = 'modification';
  if n <> 1 then raise exception 'ECHEC: journal absent (% lignes)', n; end if;
  select * into j from journal where objet = 'dab' and action = 'modification';
  if j.par is distinct from '00000000-0000-0000-0000-0000000000d1'::uuid then raise exception 'ECHEC: auteur'; end if;
  if j.cle is distinct from '30000000-0000-0000-0000-000000000001' then raise exception 'ECHEC: clé (%)', j.cle; end if;
  if j.avant->>'modele' is distinct from 'ProCash 2050xe' then raise exception 'ECHEC: valeur avant'; end if;
  if j.apres->>'modele' is distinct from 'ProCash 2250xe' then raise exception 'ECHEC: valeur après'; end if;
end $$;

-- L'admin ne peut pas écrire dans le journal
do $$
begin
  begin
    insert into journal (objet, cle, action) values ('dab','x','admin');
    raise exception 'ECHEC: insertion directe';
  exception when insufficient_privilege then null; end;
  begin
    update journal set objet = 'autre';
    raise exception 'ECHEC: modification par authenticated';
  exception when insufficient_privilege then null; end;
  begin
    delete from journal;
    raise exception 'ECHEC: suppression par authenticated';
  exception when insufficient_privilege then null; end;
end $$;

-- Le superviseur ne lit pas le journal
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000c1","role":"authenticated"}';
do $$
begin
  if exists (select 1 from journal) then raise exception 'ECHEC: lecture'; end if;
end $$;

-- Un consultant dont les sessions ont été coupées (session ouverte avant la coupure, même avec un jeton neuf)
-- n'est plus consultant ; une session ouverte après la coupure l'est (contrôle positif)
reset role;
update profils set revoque_le = now() where id = '00000000-0000-0000-0000-0000000000a1';
set local role authenticated;
select set_config('request.jwt.claims',
  json_build_object('sub','00000000-0000-0000-0000-0000000000a1','role','authenticated',
                    'iat', extract(epoch from now() + interval '1 minute')::bigint,
                    'amr', json_build_array(json_build_object('method','password','timestamp', extract(epoch from now() - interval '1 hour')::bigint)))::text, true);
do $$
begin
  if a_role('consultant') then raise exception 'ECHEC: session coupée acceptée'; end if;
end $$;
select set_config('request.jwt.claims',
  json_build_object('sub','00000000-0000-0000-0000-0000000000a1','role','authenticated',
                    'amr', json_build_array(json_build_object('method','password','timestamp', extract(epoch from now() + interval '1 minute')::bigint)))::text, true);
do $$
begin
  if not a_role('consultant') then raise exception 'ECHEC: session ouverte après la coupure refusée'; end if;
end $$;

-- Immuable même pour le propriétaire (postgres, hors RLS), et couvre toutes les tables
reset role;
do $$
declare t text;
begin
  begin
    update journal set objet = 'autre';
    raise exception 'ECHEC: journal modifié';
  exception when others then
    if sqlerrm <> 'Le journal ne se modifie pas' then raise exception 'ECHEC: journal modifié (%)', sqlerrm; end if;
  end;
  begin
    delete from journal;
    raise exception 'ECHEC: journal modifié (suppression)';
  exception when others then
    if sqlerrm <> 'Le journal ne se modifie pas' then raise exception 'ECHEC: journal modifié (suppression: %)', sqlerrm; end if;
  end;
  begin
    truncate journal;
    raise exception 'ECHEC: journal modifié (truncate)';
  exception when others then
    if sqlerrm <> 'Le journal ne se modifie pas' then raise exception 'ECHEC: journal modifié (truncate: %)', sqlerrm; end if;
  end;
  foreach t in array array['profils','banques','sites','dab','articles','checklist_items','parametres'] loop
    if not exists (select 1 from pg_trigger where tgrelid = ('public.'||t)::regclass and tgname = 'journaliser' and not tgisinternal)
      then raise exception 'ECHEC: déclencheur absent sur %', t; end if;
  end loop;
end $$;

-- Clés, création, suppression
do $$
declare c text;
begin
  insert into articles (pn, designation) values ('PN-J1','Test journal');
  select cle into c from journal where objet = 'articles' and action = 'creation' and apres->>'pn' = 'PN-J1';
  if c is distinct from 'PN-J1' then raise exception 'ECHEC: clé articles (%)', c; end if;
  update parametres set valeur = '61' where cle = 'duree_min_minutes';
  select cle into c from journal where objet = 'parametres' and action = 'modification';
  if c is distinct from 'duree_min_minutes' then raise exception 'ECHEC: clé parametres (%)', c; end if;
  delete from articles where pn = 'PN-J1';
  select cle into c from journal where objet = 'articles' and action = 'suppression';
  if c is distinct from 'PN-J1' then raise exception 'ECHEC: clé suppression (%)', c; end if;
  if (select avant->>'designation' from journal where objet='articles' and action='suppression') is distinct from 'Test journal'
    then raise exception 'ECHEC: avant de la suppression'; end if;
end $$;
rollback;
