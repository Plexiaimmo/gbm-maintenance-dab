-- Une fiche supprimée par l'administrateur ne peut plus être recréée par une tablette qui la renvoie :
-- le serveur la refuse avec « FICHE_SUPPRIMEE » et la tablette l'oublie.
create table fiches_supprimees (id uuid primary key, at timestamptz not null default now());
alter table fiches_supprimees enable row level security;
create policy fiches_supprimees_admin on fiches_supprimees for select to authenticated using (role_courant() = 'admin');

create function noter_fiche_supprimee() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into fiches_supprimees (id) values (old.id) on conflict do nothing;
  return old;
end $$;
create trigger fiches_noter_suppression after delete on fiches for each row execute function noter_fiche_supprimee();

create function refuser_fiche_supprimee() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from fiches_supprimees where id = new.id) then
    raise exception 'FICHE_SUPPRIMEE' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger fiches_refuser_supprimee before insert on fiches for each row execute function refuser_fiche_supprimee();

-- fiches déjà supprimées le 15 décembre (doublon PROXIMA-1)
insert into fiches_supprimees (id) values ('50b2794d-ec9b-4eed-b283-83fd1ea377ae') on conflict do nothing;
