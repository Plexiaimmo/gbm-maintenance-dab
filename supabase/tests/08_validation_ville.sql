-- Autonome. Résultat attendu : TESTS T16 OK — ville corrigée harmonisée (orthographe connue, sinon majuscules).
begin;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1','a@test.local'), ('00000000-0000-0000-0000-0000000000d1','adm@test.local');
insert into profils (id, nom, role) values ('00000000-0000-0000-0000-0000000000a1','A','consultant'), ('00000000-0000-0000-0000-0000000000d1','Admin','admin');
insert into dab (id, code, ville, origine) values ('30000000-0000-0000-0000-000000000001','TST-V1','Brazzaville','reference'), ('30000000-0000-0000-0000-000000000002','TST-V2','Brazzaville','reference'), ('30000000-0000-0000-0000-000000000003','TST-V3','Pointe-Noire','reference');
insert into fiches (id, dab_id, consultant_id, statut, arrivee_at, identification) values
 ('40000000-0000-0000-0000-0000000000f1','30000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-0000000000a1','terminee', now(), '{"ville":"pointe noire"}'),
 ('40000000-0000-0000-0000-0000000000f2','30000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-0000000000a1','terminee', now(), '{"ville":"mossaka"}');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
do $$ begin
  perform valider_fiche('40000000-0000-0000-0000-0000000000f1', true);
  perform valider_fiche('40000000-0000-0000-0000-0000000000f2', true);
  if (select ville from dab where code = 'TST-V1') <> 'Pointe-Noire' then raise exception 'ECHEC ville connue'; end if;
  if (select ville from dab where code = 'TST-V2') <> 'Mossaka' then raise exception 'ECHEC ville nouvelle'; end if;
end $$;
rollback;
select 'TESTS T16 OK' as resultat;
