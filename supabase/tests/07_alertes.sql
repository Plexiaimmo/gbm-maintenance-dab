-- Autonome. Résultat attendu : TESTS T15 OK — refus d'envoi visibles par l'admin seul, alertes traitées réservées à l'admin.
begin;
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000a1','a@test.local'), ('00000000-0000-0000-0000-0000000000a2','b@test.local'), ('00000000-0000-0000-0000-0000000000d1','adm@test.local');
insert into profils (id, nom, role) values ('00000000-0000-0000-0000-0000000000a1','A','consultant'), ('00000000-0000-0000-0000-0000000000a2','B','consultant'), ('00000000-0000-0000-0000-0000000000d1','Admin','admin');
set local role authenticated;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a1","role":"authenticated"}';
do $$ begin
  insert into refus_sync (table_nom, cle, motif) values ('photos', 'p1', 'refus');
  begin insert into refus_sync (consultant_id, table_nom, cle, motif) values ('00000000-0000-0000-0000-0000000000a2', 'photos', 'p2', 'x'); raise exception 'ECHEC usurpation'; exception when insufficient_privilege then null; end;
  begin insert into alertes_traitees (cle) values ('x'); raise exception 'ECHEC consultant traite une alerte'; exception when insufficient_privilege then null; end;
end $$;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000a2","role":"authenticated"}';
do $$ begin if (select count(*) from refus_sync) <> 0 then raise exception 'ECHEC un consultant voit les refus d''un autre'; end if; end $$;
set local request.jwt.claims = '{"sub":"00000000-0000-0000-0000-0000000000d1","role":"authenticated"}';
do $$ begin
  if (select count(*) from refus_sync) <> 1 then raise exception 'ECHEC admin ne voit pas les refus'; end if;
  insert into alertes_traitees (cle) values ('douteux:f1');
  if (select count(*) from parametres where cle in ('objectif_jour','heure_debut','heure_fin')) <> 3 then raise exception 'ECHEC paramètres'; end if;
end $$;
rollback;
select 'TESTS T15 OK' as resultat;
