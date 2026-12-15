-- Le consultant ne peut plus toucher une fiche validée : il demande à l'administrateur de la rouvrir.
create table demandes_fiche (
  id uuid primary key,
  fiche_id uuid not null references fiches(id) on delete cascade,
  consultant_id uuid not null default auth.uid() references profils(id),
  motif text not null check (length(trim(motif)) >= 8),
  at timestamptz not null default now(),
  traitee_at timestamptz
);
create index on demandes_fiche (fiche_id);
alter table demandes_fiche enable row level security;

-- le consultant demande sur SES fiches seulement, et lit ses demandes ; l'admin et le superviseur lisent tout
create policy demandes_creation on demandes_fiche for insert to authenticated
  with check (consultant_id = auth.uid() and traitee_at is null
              and exists (select 1 from fiches f where f.id = fiche_id and f.consultant_id = auth.uid()));
create policy demandes_lecture on demandes_fiche for select to authenticated
  using (consultant_id = auth.uid() or role_courant() in ('admin','superviseur'));
create policy demandes_admin on demandes_fiche for all to authenticated
  using (role_courant() = 'admin') with check (role_courant() = 'admin');

-- l'admin peut aussi renvoyer une fiche déjà validée (réouverture) ; cela clôt les demandes en attente
create or replace function renvoyer_fiche(p_id uuid, motif text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if role_courant() is distinct from 'admin' then raise exception 'Réservé à l''administrateur' using errcode = '42501'; end if;
  if motif is null or trim(motif) = '' then raise exception 'Le motif du renvoi est obligatoire'; end if;
  update fiches set statut = 'renvoyee', motif_renvoi = trim(motif) where id = p_id and statut in ('terminee','validee');
  if not found then raise exception 'Seule une fiche terminée ou validée peut être renvoyée'; end if;
  update demandes_fiche set traitee_at = now() where fiche_id = p_id and traitee_at is null;
end $$;
