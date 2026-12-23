-- Journal des actions : qui a changé quoi, quand. Alimenté par déclencheurs, lisible par l'admin,
-- impossible à modifier ou supprimer (même par le propriétaire de la table).
create table journal (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  par uuid default auth.uid(),
  objet text not null,
  cle text not null,
  action text not null check (action in ('creation','modification','suppression','admin')),
  avant jsonb,
  apres jsonb
);
create index journal_objet_cle on journal (objet, cle);
create index journal_at on journal (at desc);

alter table journal enable row level security;
create policy journal_lecture_admin on journal for select to authenticated using (a_role('admin'));
-- Aucune politique d'écriture ; et aucun droit d'écriture pour les rôles de l'API.
revoke all on journal from public, anon, authenticated;
grant select on journal to authenticated;

-- Immuabilité : valable aussi pour le propriétaire et le rôle postgres (hors RLS).
create function journal_immuable() returns trigger
language plpgsql set search_path = public as $$
begin
  raise exception 'Le journal ne se modifie pas';
end $$;
create trigger journal_immuable before update or delete on journal
  for each row execute function journal_immuable();
create trigger journal_immuable_vidage before truncate on journal
  for each statement execute function journal_immuable();

-- Écrit une ligne par ligne touchée ; la clé est id, pn (articles) ou cle (parametres).
create function journaliser() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ancien jsonb := case when tg_op in ('UPDATE','DELETE') then to_jsonb(old) end;
  nouveau jsonb := case when tg_op in ('INSERT','UPDATE') then to_jsonb(new) end;
  ligne jsonb := coalesce(nouveau, ancien);
begin
  insert into journal (objet, cle, action, avant, apres)
  values (
    tg_table_name,
    coalesce(ligne->>'id', ligne->>'pn', ligne->>'cle'),
    case tg_op when 'INSERT' then 'creation' when 'UPDATE' then 'modification' else 'suppression' end,
    ancien, nouveau
  );
  return null;
end $$;
revoke execute on function journaliser() from public, anon, authenticated;
revoke execute on function journal_immuable() from public, anon, authenticated;

create trigger journaliser after insert or update or delete on profils
  for each row execute function journaliser();
create trigger journaliser after insert or update or delete on banques
  for each row execute function journaliser();
create trigger journaliser after insert or update or delete on sites
  for each row execute function journaliser();
create trigger journaliser after insert or update or delete on dab
  for each row execute function journaliser();
create trigger journaliser after insert or update or delete on articles
  for each row execute function journaliser();
create trigger journaliser after insert or update or delete on checklist_items
  for each row execute function journaliser();
create trigger journaliser after insert or update or delete on parametres
  for each row execute function journaliser();
