-- 0025 : règles des appels, des chronos, des interventions, du préventif et des notifications.

create function param_num(p_cle text, defaut numeric) returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select valeur::numeric from parametres where cle = p_cle and valeur ~ '^[0-9.]+$'), defaut)
$$;

-- ───────── Notifications ─────────
create function notifier(p_dest uuid, p_type text, p_titre text, p_texte text, p_cle text, p_appel uuid default null, p_inter uuid default null) returns void
language sql security definer set search_path = public as $$
  insert into notifications (destinataire, type, titre, texte, cle, appel_id, intervention_id)
  select p_dest, p_type, p_titre, p_texte, p_cle, p_appel, p_inter where p_dest is not null
  on conflict (destinataire, cle) do nothing
$$;
create function notifier_superviseurs(p_type text, p_titre text, p_texte text, p_cle text, p_appel uuid default null, p_inter uuid default null) returns void
language sql security definer set search_path = public as $$
  select notifier(id, p_type, p_titre, p_texte, p_cle, p_appel, p_inter) from profils where actif and roles && array['admin','superviseur']
$$;
create function notifications_lues(p_ids bigint[]) returns void language sql security definer set search_path = public as $$
  update notifications set lu_at = now() where destinataire = auth.uid() and lu_at is null and id = any(p_ids) and autorise_courant()
$$;

-- ───────── Chronos ─────────
-- Secondes écoulées depuis l'appel, sans les attentes (deux attentes simultanées ne comptent qu'une fois). Nul si l'événement n'a pas eu lieu.
create function ecoule_s(p_appel uuid, p_jusqua timestamptz) returns numeric language sql stable security definer set search_path = public as $$
  select case when p_jusqua is null then null else greatest(0, extract(epoch from p_jusqua - a.appele_at) - coalesce((
    select sum(extract(epoch from upper(r) - lower(r))) from (
      select unnest(range_agg(tstzrange(greatest(w.debut, a.appele_at), least(coalesce(w.fin, p_jusqua), p_jusqua)))) as r
      from appel_attentes w where w.appel_id = a.id and greatest(w.debut, a.appele_at) < least(coalesce(w.fin, p_jusqua), p_jusqua)) x), 0)) end
  from appels a where a.id = p_appel
$$;

create function cibler_appel() returns trigger language plpgsql security definer set search_path = public as $$
declare d jsonb;
begin
  select c.delais -> new.priorite into d from dab join sites s on s.id = dab.site_id join contrats c on c.banque_id = s.banque_id where dab.id = new.dab_id;
  new.cible_arrivee_h := coalesce((d->>'arrivee')::numeric, case new.priorite when 'critique' then 2 when 'haute' then 8 when 'normale' then 24 else 72 end);
  new.cible_remise_h := coalesce((d->>'remise')::numeric, case new.priorite when 'critique' then 4 when 'haute' then 24 when 'normale' then 72 else 168 end);
  new.maj_at := now();
  return new;
end $$;
create trigger appels_cibles before insert or update of priorite, dab_id on appels for each row execute function cibler_appel();

create view v_appels with (security_invoker = true) as
select a.*, 'A' || lpad(a.numero::text, 5, '0') as reference,
  d.code as dab_code, d.identifiant_banque, d.marque, d.modele, coalesce(d.ville, s.ville) as ville,
  coalesce(s.nom, d.agence_saisie) as agence, b.code as banque_code, b.nom as banque,
  w.motif as attente_motif, w.debut as attente_depuis,
  round(e.arrivee) as ecoule_arrivee_s, round(e.remise) as ecoule_remise_s,
  -- échéances : nulles pendant une attente ou quand le chrono est arrêté
  case when a.premiere_arrivee_at is null and w.id is null and a.statut in ('recu','pris','en_cours') then now() + make_interval(secs => (a.cible_arrivee_h * 3600 - e.arrivee)::double precision) end as echeance_arrivee,
  case when a.remis_at is null and w.id is null and a.statut in ('recu','pris','en_cours') then now() + make_interval(secs => (a.cible_remise_h * 3600 - e.remise)::double precision) end as echeance_remise
from appels a join dab d on d.id = a.dab_id
left join sites s on s.id = d.site_id left join banques b on b.id = s.banque_id
left join lateral (select * from appel_attentes w where w.appel_id = a.id and w.fin is null order by w.debut desc limit 1) w on true
cross join lateral (select ecoule_s(a.id, coalesce(a.premiere_arrivee_at, a.fin_at, now())) as arrivee,
                           ecoule_s(a.id, coalesce(a.remis_at, a.fin_at, now())) as remise) e;

-- L'état d'un appel se déduit toujours de ses visites : l'ordre d'arrivée des envois hors ligne ne change rien au résultat.
create function recalculer_appel(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare a appels; d interventions; ouvert boolean; st text;
begin
  select * into a from appels where id = p_id for update;
  if not found then return; end if;
  -- Terminé au bureau : seule une visite reçue après cette décision (tablette hors ligne) fait foi.
  if a.statut in ('annule','sans_suite','resolu_distance') then
    if a.fusionne_dans is not null or not exists (select 1 from interventions where appel_id = p_id and type = 'curatif' and statut <> 'annulee' and recu_at > a.fin_at) then return; end if;
    perform notifier_superviseurs('visite_tardive', 'Visite reçue sur un appel déjà terminé', 'A' || lpad(a.numero::text, 5, '0'), 'tardive:' || p_id, p_id);
  end if;
  -- attentes nées d'une visite
  delete from appel_attentes w where w.appel_id = p_id and w.intervention_id is not null
    and not exists (select 1 from interventions i where i.id = w.intervention_id and i.resultat = 'attente' and i.termine_at is not null and i.statut <> 'annulee');
  insert into appel_attentes (appel_id, intervention_id, motif, debut)
    select p_id, i.id, coalesce(i.resultat_motif, 'autre'), i.termine_at from interventions i
    where i.appel_id = p_id and i.type = 'curatif' and i.resultat = 'attente' and i.termine_at is not null and i.statut <> 'annulee'
    on conflict (intervention_id) do update set motif = excluded.motif, debut = excluded.debut;
  update appel_attentes w set fin = least(w.fin_manuelle, (
      select min(coalesce(i.parti_at, i.arrivee_at)) from interventions i
      where i.appel_id = p_id and i.type = 'curatif' and i.statut <> 'annulee' and i.id is distinct from w.intervention_id and coalesce(i.parti_at, i.arrivee_at) >= w.debut))
    where w.appel_id = p_id;
  select * into d from interventions where appel_id = p_id and type = 'curatif' and statut <> 'annulee' order by coalesce(arrivee_at, parti_at) desc nulls last limit 1;
  select exists (select 1 from appel_attentes where appel_id = p_id and fin is null) into ouvert;
  st := case
    when d.id is null then case when ouvert then 'en_attente' when a.technicien_id is null then 'recu' else 'pris' end
    when d.termine_at is null then case when d.statut = 'en_route' then 'pris' else 'en_cours' end
    when d.resultat = 'repare' then case when d.statut = 'validee' then 'cloture' else 'resolu' end
    when d.resultat = 'hors_gbm' then 'hors_gbm'
    when ouvert then 'en_attente'
    else 'pris' end;
  update appels set statut = st,
    premiere_arrivee_at = (select min(arrivee_at) from interventions where appel_id = p_id and type = 'curatif' and statut <> 'annulee'),
    remis_at = case when st in ('resolu','cloture') then d.termine_at end,
    fin_at = case when st in ('resolu','cloture','hors_gbm') then d.termine_at end,
    maj_at = now()
  where id = p_id;
end $$;

-- ───────── Appels : gestes ─────────
create function creer_appel(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid := (p->>'id')::uuid; v_dab dab; v_appele timestamptz; v_saisi timestamptz; v_couv text; v_reprise uuid; v_num bigint; v_prio text; v_code text;
begin
  if not (est_superviseur() or role_saisie('technicien')) then raise exception 'Réservé aux techniciens et superviseurs' using errcode = '42501'; end if;
  if v_id is null then perform refuser('Identifiant manquant'); end if;
  if exists (select 1 from appels where id = v_id) then return v_id; end if;
  select * into v_dab from dab where id = dab_courant((p->>'dab_id')::uuid);
  if not found then perform refuser('DAB_INCONNU'); end if;
  if coalesce(p->>'symptome', '') = '' then perform refuser('Choisissez le symptôme.'); end if;
  v_saisi := least(coalesce((p->>'saisi_at')::timestamptz, now()), now());
  v_appele := least(coalesce((p->>'appele_at')::timestamptz, v_saisi), now());
  if not est_superviseur() then v_appele := v_saisi;
  elsif v_appele < v_saisi - interval '5 minutes' and coalesce(trim(p->>'motif_heure'), '') = '' then
    perform refuser('Expliquez pourquoi l''heure de l''appel est antérieure à la saisie.');
  end if;
  v_prio := coalesce(p->>'priorite', 'normale');
  select case when c.id is not null then 'contrat' when v_dab.garantie_fin >= current_date then 'garantie' else 'hors_contrat' end into v_couv
    from (select 1) x left join sites s on s.id = v_dab.site_id left join contrats c on c.banque_id = s.banque_id and c.actif;
  select i.id into v_reprise from interventions i where i.dab_id = v_dab.id and i.type = 'curatif' and i.resultat = 'repare'
    and i.termine_at between v_appele - make_interval(days => param_num('reprise_jours', 7)::int) and v_appele order by i.termine_at desc limit 1;
  insert into appels (id, dab_id, symptome, description, source, ref_banque, appelant, appele_at, saisi_at, motif_heure, priorite, a_l_arret, couverture, reprise_de, cree_par)
  values (v_id, v_dab.id, p->>'symptome', nullif(trim(p->>'description'), ''), coalesce(p->>'source', 'telephone'), nullif(trim(p->>'ref_banque'), ''),
    nullif(trim(p->>'appelant'), ''), v_appele, v_saisi, nullif(trim(p->>'motif_heure'), ''), v_prio, coalesce((p->>'a_l_arret')::boolean, p->>'symptome' = 'hors_service'), v_couv, v_reprise, auth.uid())
  returning numero into v_num;
  if coalesce((p->>'prendre')::boolean, false) and role_saisie('technicien') then
    update appels set technicien_id = auth.uid(), pris_at = v_saisi, statut = 'pris' where id = v_id;
  elsif p->>'technicien_id' is not null and est_superviseur() then
    perform assigner_appel(v_id, (p->>'technicien_id')::uuid);
  end if;
  v_code := v_dab.code;
  if v_prio = 'critique' then perform notifier_superviseurs('critique', 'Appel critique', v_code || ' : appel A' || lpad(v_num::text, 5, '0'), 'critique:' || v_id, v_id); end if;
  if v_couv = 'hors_contrat' then perform notifier_superviseurs('hors_contrat', 'Appel hors contrat', v_code, 'hors_contrat:' || v_id, v_id); end if;
  return v_id;
end $$;

create function prendre_appel(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare a appels;
begin
  if not role_saisie('technicien') then raise exception 'Réservé aux techniciens' using errcode = '42501'; end if;
  select * into a from appels where id = p_id for update;
  if not found then perform refuser('Appel introuvable'); end if;
  if a.technicien_id = auth.uid() then return; end if;
  if a.technicien_id is not null then perform refuser('Cet appel est déjà pris par ' || (select nom from profils where id = a.technicien_id) || '.'); end if;
  if a.statut <> 'recu' and a.statut <> 'en_attente' then perform refuser('Cet appel n''est plus à prendre.'); end if;
  update appels set technicien_id = auth.uid(), pris_at = now() where id = p_id;
  perform recalculer_appel(p_id);
end $$;

create function assigner_appel(p_id uuid, p_technicien uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_ref text;
begin
  if not est_superviseur() then raise exception 'Réservé aux superviseurs' using errcode = '42501'; end if;
  if p_technicien is not null and not exists (select 1 from profils where id = p_technicien and actif and 'technicien' = any(roles)) then
    perform refuser('Choisissez un technicien actif.'); end if;
  update appels set technicien_id = p_technicien, pris_at = case when p_technicien is null then null else now() end
    where id = p_id and statut in ('recu','pris','en_cours','en_attente') returning 'A' || lpad(numero::text, 5, '0') into v_ref;
  if not found then perform refuser('Cet appel est déjà terminé.'); end if;
  perform recalculer_appel(p_id);
  if p_technicien is distinct from auth.uid() then
    perform notifier(p_technicien, 'assigne', 'Un appel vous est assigné', (select d.code from dab d join appels a on a.dab_id = d.id where a.id = p_id) || ' : appel ' || v_ref,
      'assigne:' || p_id || ':' || extract(epoch from now())::bigint, p_id);
  end if;
end $$;

create function modifier_appel(p_id uuid, p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare a appels;
begin
  if not est_superviseur() then raise exception 'Réservé aux superviseurs' using errcode = '42501'; end if;
  select * into a from appels where id = p_id for update;
  if not found then perform refuser('Appel introuvable'); end if;
  if p ? 'appele_at' and (p->>'appele_at')::timestamptz <> a.appele_at then
    if coalesce(trim(p->>'motif_heure'), '') = '' then perform refuser('Expliquez pourquoi l''heure de l''appel change.'); end if;
    if (p->>'appele_at')::timestamptz > a.saisi_at then perform refuser('L''heure de l''appel ne peut pas être après sa saisie.'); end if;
  end if;
  update appels set priorite = coalesce(p->>'priorite', priorite), a_l_arret = coalesce((p->>'a_l_arret')::boolean, a_l_arret),
    description = coalesce(p->>'description', description), ref_banque = coalesce(p->>'ref_banque', ref_banque), appelant = coalesce(p->>'appelant', appelant),
    appele_at = coalesce((p->>'appele_at')::timestamptz, appele_at), motif_heure = coalesce(nullif(trim(p->>'motif_heure'), ''), motif_heure), maj_at = now()
  where id = p_id;
end $$;

-- Sorties décidées au bureau, sans visite
create function terminer_appel(p_id uuid, p_statut text, p_motif text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not est_superviseur() then raise exception 'Réservé aux superviseurs' using errcode = '42501'; end if;
  if p_statut not in ('resolu_distance','sans_suite','annule') then perform refuser('Issue inconnue'); end if;
  if coalesce(trim(p_motif), '') = '' then perform refuser('Indiquez le motif.'); end if;
  if exists (select 1 from interventions where appel_id = p_id and termine_at is null and statut <> 'annulee') then perform refuser('Un technicien est en intervention sur cet appel. Si la visite a été abandonnée, annulez-la depuis sa fiche.'); end if;
  update appels set statut = p_statut, motif_fin = trim(p_motif), fin_at = now(), remis_at = case when p_statut = 'resolu_distance' then now() end, maj_at = now()
    where id = p_id and statut in ('recu','pris','en_attente');
  if not found then perform refuser('Cet appel est déjà terminé.'); end if;
  update appel_attentes set fin = now() where appel_id = p_id and fin is null;
end $$;

create function fusionner_appels(p_garde uuid, p_doublon uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not est_superviseur() then raise exception 'Réservé aux superviseurs' using errcode = '42501'; end if;
  if p_garde = p_doublon or (select dab_id from appels where id = p_garde) is distinct from (select dab_id from appels where id = p_doublon) then
    perform refuser('Deux appels ne fusionnent que s''ils concernent le même DAB.'); end if;
  if (select statut from appels where id = p_garde) not in ('recu','pris','en_cours','en_attente') then perform refuser('L''appel gardé est déjà terminé.'); end if;
  if exists (select 1 from interventions where appel_id = p_doublon and statut <> 'annulee') then perform refuser('Le doublon a déjà une visite : gardez celui-là.'); end if;
  update appels set statut = 'annule', fusionne_dans = p_garde, motif_fin = 'Doublon fusionné', fin_at = now(), maj_at = now()
    where id = p_doublon and statut in ('recu','pris','en_attente');
  if not found then perform refuser('Le doublon est déjà terminé.'); end if;
  -- le client a appelé au plus tôt des deux
  update appels g set appele_at = least(g.appele_at, x.appele_at), maj_at = now() from appels x where g.id = p_garde and x.id = p_doublon;
end $$;

create function reprendre_appel(p_id uuid, p_at timestamptz default now()) returns void language plpgsql security definer set search_path = public as $$
begin
  if not (est_superviseur() or (role_saisie('technicien') and exists (select 1 from appels where id = p_id and technicien_id = auth.uid()))) then
    raise exception 'Réservé au technicien de l''appel et aux superviseurs' using errcode = '42501'; end if;
  update appel_attentes set fin_manuelle = greatest(debut, least(p_at, now())) where appel_id = p_id and fin is null and debut <= p_at;  -- une attente née après ce geste reste ouverte
  -- posée par le bureau ou par un collègue (pas par une fiche de cette personne) : le dire, sinon elle croit les chronos repartis
  if not found and exists (select 1 from appel_attentes t left join interventions i on i.id = t.intervention_id where t.appel_id = p_id and t.fin is null and i.technicien_id is distinct from auth.uid()) then
    perform refuser('Cet appel a été mis en attente après votre geste. Touchez de nouveau « Reprendre » si l''attente est finie.'); end if;
  perform recalculer_appel(p_id);
end $$;
create function mettre_en_attente(p_id uuid, p_motif text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not est_superviseur() then raise exception 'Réservé aux superviseurs' using errcode = '42501'; end if;
  if not exists (select 1 from listes where type = 'attente' and code = p_motif) then perform refuser('Choisissez le motif d''attente.'); end if;
  if not exists (select 1 from appels where id = p_id and statut in ('recu','pris')) then perform refuser('Cet appel ne peut pas être mis en attente.'); end if;
  insert into appel_attentes (appel_id, motif, debut) values (p_id, p_motif, now());
  perform recalculer_appel(p_id);
end $$;

-- ───────── DAB ajouté sur le terrain par un technicien, ou au bureau ─────────
create function calculer_code_dab(p_banque text, p_ville text, p_agence text) returns text language plpgsql stable security definer set search_path = public as $$
declare b text; v text; a text; n int := 1;
begin
  b := left(regexp_replace(upper(translate(p_banque, 'àâäéèêëîïôöùûüçÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ', 'aaaeeeeiioouuucAAAEEEEIIOOUUUC')), '[^A-Z0-9]', '', 'g'), 8);
  a := trim(both '-' from regexp_replace(upper(translate(p_agence, 'àâäéèêëîïôöùûüçÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ', 'aaaeeeeiioouuucAAAEEEEIIOOUUUC')), '[^A-Z0-9]+', '-', 'g'));
  v := regexp_replace(upper(translate(p_ville, 'àâäéèêëîïôöùûüçÀÂÄÉÈÊËÎÏÔÖÙÛÜÇ', 'aaaeeeeiioouuucAAAEEEEIIOOUUUC')), '[^A-Z]', '', 'g');
  v := coalesce((select c from (values ('BRAZZAVILLE','BZV'),('POINTENOIRE','PNR'),('DOLISIE','DLS'),('NKAYI','NKY'),('OUESSO','OUE'),('OWANDO','OWD'),('OYO','OYO'),
    ('IMPFONDO','IMP'),('MADINGOU','MDG'),('SIBITI','SBT'),('KINKALA','KKL'),('DJAMBALA','DJB'),('EWO','EWO'),('GAMBOMA','GMB'),('MOSSENDJO','MSJ'),('MAKOUA','MKA'),
    ('LOANDJILI','LDJ'),('MOUYONDZI','MYD'),('BOKO','BKO'),('NGO','NGO')) t(nom, c) where nom = v), left(v, 3));
  if length(coalesce(b, '')) < 2 or length(coalesce(v, '')) < 3 or coalesce(a, '') = '' then perform refuser('Banque, ville et agence sont nécessaires pour calculer le code.'); end if;
  while exists (select 1 from dab where code = b || '-' || v || '-' || a || '-' || n) loop n := n + 1; end loop;
  return b || '-' || v || '-' || a || '-' || n;
end $$;

create function creer_dab(p jsonb) returns text language plpgsql security definer set search_path = public as $$
declare v_id uuid := coalesce((p->>'id')::uuid, gen_random_uuid()); v_b banques; v_site uuid; v_code text; v_bureau boolean := est_superviseur();
begin
  if not (v_bureau or role_saisie('technicien')) then raise exception 'Réservé aux techniciens et superviseurs' using errcode = '42501'; end if;
  select code into v_code from dab where id = v_id;
  if found then return v_code; end if;
  select * into v_b from banques where id = (p->>'banque_id')::uuid;
  if not found then perform refuser('Choisissez la banque.'); end if;
  perform pg_advisory_xact_lock(hashtext('creer_dab'));
  v_code := calculer_code_dab(v_b.code, p->>'ville', p->>'agence');
  select id into v_site from sites where banque_id = v_b.id and lower(trim(nom)) = lower(trim(p->>'agence')) and lower(coalesce(ville, '')) = lower(trim(p->>'ville')) limit 1;
  if v_site is null then insert into sites (banque_id, nom, ville) values (v_b.id, trim(p->>'agence'), trim(p->>'ville')) returning id into v_site; end if;
  insert into dab (id, code, site_id, marque, modele, numero_serie, identifiant_banque, ville, emplacement, origine, cree_par)
  values (v_id, v_code, v_site, nullif(trim(p->>'marque'), ''), nullif(trim(p->>'modele'), ''), nullif(trim(p->>'numero_serie'), ''), nullif(trim(p->>'identifiant_banque'), ''),
    trim(p->>'ville'), nullif(trim(p->>'emplacement'), ''), case when v_bureau then 'reference' else 'nouveau_a_verifier' end, auth.uid());
  if not v_bureau then perform notifier_superviseurs('nouveau_dab', 'Nouveau DAB à vérifier', v_code, 'dab:' || v_id); end if;
  return v_code;
end $$;

-- ───────── Interventions ─────────
-- La tablette envoie la fiche entière à chaque fois. Rien n'est refusé pour un manque : les manques sont calculés et montrés.
create function enregistrer_intervention(p jsonb) returns jsonb language plpgsql security definer set search_path = public as $$
declare v_id uuid := (p->>'id')::uuid; o interventions; n interventions; r jsonb; v_code text; v_dab uuid; v_appel uuid := (p->>'appel_id')::uuid; v_suivant uuid; v_refus text;
begin
  if not role_saisie('technicien') then raise exception 'Réservé aux techniciens' using errcode = '42501'; end if;
  select * into o from interventions where id = v_id for update;
  if found then
    if o.technicien_id <> auth.uid() then perform refuser('Cette fiche appartient à un autre technicien.'); end if;
    if p->>'appareil' is not distinct from o.appareil and (p->>'revision')::bigint <= o.revision then return jsonb_build_object('statut', o.statut, 'revision', o.revision); end if;
  end if;
  -- Rien ne se perd et rien n'écrase : la saisie refusée est gardée entière et signalée au bureau.
  if o.id is not null then
    v_refus := case when o.statut = 'validee' then 'Fiche déjà validée par le bureau.' when o.statut = 'annulee' then 'Visite annulée' || coalesce(' : ' || o.motif_annulation, '') || '.'
      when p->>'appareil' is distinct from o.appareil and coalesce((p->>'base')::bigint, 0) <> o.revision then 'Fiche modifiée depuis une autre tablette.' end;
    if v_refus is not null then
      insert into saisies_refusees (intervention_id, motif, contenu) values (v_id, v_refus, p) on conflict do nothing;
      if found then perform notifier_superviseurs('saisie_refusee', 'Saisie arrivée trop tard', (select code from dab where id = o.dab_id) || ' : à lire sur la fiche', 'refus:' || v_id || ':' || md5(p::text), o.appel_id, v_id); end if;
      return jsonb_build_object('statut', o.statut, 'revision', o.revision, 'refus', v_refus);
    end if;
  end if;
  v_dab := dab_courant((p->>'dab_id')::uuid);
  -- appel fusionné entre-temps : la visite compte pour l'appel gardé
  loop select fusionne_dans into v_suivant from appels where id = v_appel; exit when v_suivant is null; v_appel := v_suivant; end loop;
  if p->>'statut' not in ('en_route','sur_site','terminee','annulee') then perform refuser('Statut inconnu'); end if;
  if not exists (select 1 from dab where id = v_dab) then perform refuser('DAB_INCONNU'); end if;
  if p->>'statut' = 'annulee' and (o.termine_at is not null or coalesce(p->>'termine_at', '') <> '') then perform refuser('Une fiche terminée ne s''annule pas.'); end if;
  if p->>'type' = 'curatif' and not exists (select 1 from appels where id = v_appel) then perform refuser('APPEL_INCONNU'); end if;

  insert into interventions as i (id, type, appel_id, liee_a, dab_id, technicien_id, accompagnants, statut, parti_at, arrivee_at, arrivee_lat, arrivee_lng, arrivee_precision, gps_motif,
    fraude, coffre, identification, diagnostic, travaux, modules, resultat, resultat_motif, test_ok, cloture, termine_at, resultat_termine, revision, appareil)
  values (v_id, p->>'type', v_appel, (p->>'liee_a')::uuid, v_dab, auth.uid(),
    coalesce((select array_agg(x::uuid) from jsonb_array_elements_text(coalesce(p->'accompagnants', '[]')) x where x::uuid <> auth.uid()), '{}'),
    p->>'statut', (p->>'parti_at')::timestamptz, (p->>'arrivee_at')::timestamptz, (p->>'arrivee_lat')::float8, (p->>'arrivee_lng')::float8, (p->>'arrivee_precision')::float8, p->>'gps_motif',
    coalesce(p->'fraude', '{}'), coalesce(p->'coffre', '{}'), coalesce(p->'identification', '{}'), coalesce(p->'diagnostic', '{}'), coalesce(p->'travaux', '{}'), coalesce(p->'modules', '{}'),
    p->>'resultat', p->>'resultat_motif', (p->>'test_ok')::boolean, coalesce(p->'cloture', '{}'),
    case when p->>'statut' = 'terminee' then least(coalesce((p->>'termine_at')::timestamptz, now()), now()) end,
    case when p->>'statut' = 'terminee' then p->>'resultat' end, coalesce((p->>'revision')::bigint, 1), p->>'appareil')
  on conflict (id) do update set accompagnants = excluded.accompagnants, statut = excluded.statut, parti_at = excluded.parti_at,
    arrivee_at = excluded.arrivee_at, arrivee_lat = excluded.arrivee_lat, arrivee_lng = excluded.arrivee_lng, arrivee_precision = excluded.arrivee_precision, gps_motif = excluded.gps_motif,
    fraude = excluded.fraude, coffre = excluded.coffre, identification = excluded.identification, diagnostic = excluded.diagnostic, travaux = excluded.travaux, modules = excluded.modules,
    resultat = excluded.resultat, resultat_motif = excluded.resultat_motif, test_ok = excluded.test_ok, cloture = excluded.cloture,
    -- rouvrir une fiche pour la corriger ne change pas l'heure de remise en service, sauf si le résultat change
    termine_at = case when i.termine_at is not null and (excluded.termine_at is null or i.resultat_termine is not distinct from excluded.resultat) then i.termine_at else excluded.termine_at end,
    resultat_termine = case when excluded.termine_at is not null then excluded.resultat else i.resultat_termine end,
    revision = greatest(excluded.revision, i.revision + 1), appareil = excluded.appareil, maj_at = now()
  returning * into n;

  if o.id is null or o.statut is distinct from n.statut then
    insert into intervention_historique (intervention_id, par, action, details) values (v_id, auth.uid(), 'statut', jsonb_build_object('avant', o.statut, 'apres', n.statut));
  elsif o.termine_at is not null then
    insert into intervention_historique (intervention_id, par, action) values (v_id, auth.uid(), 'modification_apres_terminer');
  end if;

  delete from intervention_reponses where intervention_id = v_id;
  insert into intervention_reponses (intervention_id, item_id, valeur, commentaire)
    select v_id, x->>'item_id', x->>'valeur', nullif(trim(x->>'commentaire'), '') from jsonb_array_elements(coalesce(p->'reponses', '[]')) x
    where exists (select 1 from checklist_items c where c.id = x->>'item_id');

  delete from intervention_pieces where intervention_id = v_id and applique_at is null
    and id not in (select (x->>'id')::uuid from jsonb_array_elements(coalesce(p->'pieces', '[]')) x);
  for r in select * from jsonb_array_elements(coalesce(p->'pieces', '[]')) loop
    insert into intervention_pieces as ip (id, intervention_id, pose_pn, pose_sn, pose_quantite, source, source_dab_id, retrait_pn, retrait_sn, retrait_illisible, motif_non_retour)
    values ((r->>'id')::uuid, v_id, nullif(trim(r->>'pose_pn'), ''), nullif(trim(r->>'pose_sn'), ''), greatest(1, coalesce((r->>'pose_quantite')::int, 1)), coalesce(r->>'source', 'stock'), dab_courant((r->>'source_dab_id')::uuid),
      nullif(trim(r->>'retrait_pn'), ''), nullif(trim(r->>'retrait_sn'), ''), coalesce((r->>'retrait_illisible')::boolean, false), nullif(r->>'motif_non_retour', ''))
    on conflict (id) do update set pose_pn = excluded.pose_pn, pose_sn = excluded.pose_sn, pose_quantite = excluded.pose_quantite, source = excluded.source, source_dab_id = excluded.source_dab_id,
      retrait_pn = excluded.retrait_pn, retrait_sn = excluded.retrait_sn, retrait_illisible = excluded.retrait_illisible, motif_non_retour = excluded.motif_non_retour
    where ip.applique_at is null and ip.intervention_id = v_id;
  end loop;

  if n.type = 'curatif' then
    update appels set technicien_id = auth.uid(), pris_at = coalesce(pris_at, now()) where id = n.appel_id and technicien_id is null;
  end if;
  if n.statut = 'terminee' then perform appliquer_pieces(v_id); end if;
  if n.appel_id is not null and n.type = 'curatif' then perform recalculer_appel(n.appel_id); end if;

  select code into v_code from dab where id = n.dab_id;
  if (n.fraude->>'suspect')::boolean then
    perform notifier_superviseurs('fraude', 'Suspicion de fraude', v_code || ' : prévenez la banque', 'fraude:' || v_id, n.appel_id, v_id);
  end if;
  return jsonb_build_object('statut', n.statut, 'revision', n.revision);
end $$;

create function enregistrer_photo_intervention(p jsonb) returns void language plpgsql security definer set search_path = public as $$
begin
  if not intervention_a_moi(p->>'intervention_id') then perform refuser('Cette fiche n''est pas la vôtre.'); end if;
  if p->>'storage_path' not like 'interventions/' || (p->>'intervention_id') || '/%' then perform refuser('Chemin de photo invalide'); end if;
  insert into intervention_photos (id, intervention_id, cible, storage_path, prise_at, prise_tablette_at)
  values ((p->>'id')::uuid, (p->>'intervention_id')::uuid, p->>'cible', p->>'storage_path', (p->>'prise_at')::timestamptz, (p->>'prise_tablette_at')::timestamptz)
  on conflict (id) do update set storage_path = excluded.storage_path, prise_at = excluded.prise_at, prise_tablette_at = excluded.prise_tablette_at, recu_at = now()
    where intervention_photos.intervention_id = excluded.intervention_id and intervention_modifiable(p->>'intervention_id');
end $$;

-- Ce qui manque et ce qui surprend, pour la personne qui valide
create function controle_intervention(p_id uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare i interventions; s sites; m text[] := '{}'; g text[] := '{}'; photos text[]; dist numeric;
begin
  if not membre_equipe() then raise exception 'Accès refusé' using errcode = '42501'; end if;
  select * into i from interventions where id = p_id;
  if not found then return null; end if;
  select st.* into s from dab d join sites st on st.id = d.site_id where d.id = i.dab_id;
  select coalesce(array_agg(cible), '{}') into photos from intervention_photos where intervention_id = p_id;
  if i.arrivee_at is null then m := array_append(m, 'Heure d''arrivée'); end if;
  if i.liee_a is null and not 'arrivee' = any(photos) then m := array_append(m, 'Photo d''arrivée'); end if;
  if i.type = 'curatif' then
    if coalesce(i.diagnostic->>'module', '') = '' or coalesce(i.diagnostic->>'cause', '') = '' then m := array_append(m, 'Diagnostic (module et cause)'); end if;
    if i.resultat = 'repare' and i.test_ok is distinct from true then m := array_append(m, 'Test de fonctionnement'); end if;
    if i.resultat = 'repare' and not 'apres' = any(photos) then m := array_append(m, 'Photo après réparation'); end if;
  end if;
  if i.resultat is null then m := array_append(m, 'Résultat'); end if;
  if i.liee_a is null and not 'signature' = any(photos) and coalesce(i.cloture->>'motif_absence', '') = '' then m := array_append(m, 'Signature ou motif d''absence'); end if;
  if exists (select 1 from intervention_pieces p where p.intervention_id = p_id and p.pose_pn is null and p.retrait_sn is null and not p.retrait_illisible) then m := array_append(m, 'Numéro de la pièce retirée'); end if;
  if exists (select 1 from intervention_pieces p where p.intervention_id = p_id and p.pose_pn is not null and p.retrait_sn is null and not p.retrait_illisible and p.motif_non_retour is null
     and coalesce((select reparable from articles where pn = p.pose_pn), true)) then m := array_append(m, 'Pièce retirée non déclarée'); end if;
  if i.termine_at is not null and i.arrivee_at is not null and extract(epoch from i.termine_at - i.arrivee_at) / 60 < param_num('duree_min_curatif_minutes', 10) then
    g := array_append(g, format('Visite de %s min seulement', greatest(0, round(extract(epoch from i.termine_at - i.arrivee_at) / 60)))); end if;
  if i.arrivee_lat is null then g := array_append(g, case when i.gps_motif = 'refuse' then 'GPS refusé' else 'GPS absent' end);
  elsif s.lat is not null then
    dist := distance_metres(i.arrivee_lat, i.arrivee_lng, s.lat, s.lng);
    if dist > param_num('distance_max_metres', 300) then g := array_append(g, format('GPS à %s m du site', round(dist))); end if;
  end if;
  if exists (select 1 from interventions x where x.technicien_id = i.technicien_id and x.statut <> 'annulee' and x.id <> i.id and x.dab_id <> i.dab_id and x.arrivee_at is not null and i.arrivee_at is not null
     and tstzrange(x.arrivee_at, greatest(x.arrivee_at, coalesce(x.termine_at, x.arrivee_at)), '[]') && tstzrange(i.arrivee_at, greatest(i.arrivee_at, coalesce(i.termine_at, i.arrivee_at)), '[]')) then
    g := array_append(g, 'Chevauche une autre visite du technicien'); end if;
  if exists (select 1 from intervention_photos ph where ph.intervention_id = p_id and ph.prise_at is not null
     and (ph.prise_at < i.arrivee_at - interval '10 minutes' or ph.prise_at > coalesce(i.termine_at, now()) + interval '10 minutes')) then
    g := array_append(g, 'Photo prise hors de la visite'); end if;
  if (i.fraude->>'suspect')::boolean then g := array_append(g, 'Suspicion de fraude signalée'); end if;
  return jsonb_build_object('manques', to_jsonb(m), 'signaux', to_jsonb(g));
end $$;

create function valider_intervention(p_id uuid, p_maj_dab boolean default true) returns void language plpgsql security definer set search_path = public as $$
declare i interventions; x jsonb;
begin
  if not est_superviseur() then raise exception 'Réservé aux superviseurs' using errcode = '42501'; end if;
  select * into i from interventions where id = p_id for update;
  if not found then perform refuser('Fiche introuvable'); end if;
  if i.technicien_id = auth.uid() or auth.uid() = any(i.accompagnants) then perform refuser('Vous avez participé à cette visite : une autre personne doit la valider.'); end if;
  if i.statut <> 'terminee' then perform refuser('Seule une fiche terminée peut être validée.'); end if;
  update interventions set statut = 'validee', valide_par = auth.uid(), valide_at = now(), motif_renvoi = null, maj_at = now() where id = p_id;
  insert into intervention_historique (intervention_id, par, action, details) values (p_id, auth.uid(), 'statut', '{"avant":"terminee","apres":"validee"}');
  x := i.identification;
  if p_maj_dab then
    if coalesce(trim(x->>'numero_serie'), '') <> '' and exists (select 1 from dab where id <> i.dab_id and cle_sn(numero_serie) = cle_sn(x->>'numero_serie')) then
      perform refuser('Ce numéro de série est déjà celui d''un autre DAB. Validez sans modifier le DAB, ou renvoyez la fiche.'); end if;
    update dab set numero_serie = coalesce(nullif(trim(x->>'numero_serie'), ''), numero_serie), modele = coalesce(nullif(trim(x->>'modele'), ''), modele),
      marque = coalesce(nullif(trim(x->>'marque'), ''), marque), identifiant_banque = coalesce(nullif(trim(x->>'identifiant_banque'), ''), identifiant_banque)
    where id = i.dab_id and coalesce(nullif(trim(x->>'numero_serie'), ''), nullif(trim(x->>'modele'), ''), nullif(trim(x->>'marque'), ''), nullif(trim(x->>'identifiant_banque'), '')) is not null;
    if i.arrivee_lat is not null and coalesce(i.arrivee_precision, 999) <= 50 then
      update sites set lat = i.arrivee_lat, lng = i.arrivee_lng where id = (select site_id from dab where id = i.dab_id) and lat is null; end if;
  end if;
  -- points non conformes d'un préventif : travaux à planifier
  insert into travaux (dab_id, libelle, origine)
    select i.dab_id, c.libelle || coalesce(' : ' || r.commentaire, ''), 'checklist:' || p_id || ':' || r.item_id
    from intervention_reponses r join checklist_items c on c.id = r.item_id where r.intervention_id = p_id and r.valeur = 'NOK' on conflict (origine) do nothing;
  insert into travaux (dab_id, libelle, origine)
    select i.dab_id, 'Remplacer : ' || coalesce((select libelle from listes where type = 'module' and code = m.key), m.key), 'module:' || p_id || ':' || m.key
    from jsonb_each_text(i.modules) m where m.value = 'A_remplacer' on conflict (origine) do nothing;
  if i.type = 'curatif' and i.appel_id is not null then perform recalculer_appel(i.appel_id); end if;
end $$;

-- Visite ouverte par erreur ou abandonnée : l'appel redevient traitable. Ce que la tablette enverrait ensuite est gardé à part.
create function annuler_visite(p_id uuid, p_motif text) returns void language plpgsql security definer set search_path = public as $$
declare i interventions;
begin
  if not est_superviseur() then raise exception 'Réservé aux superviseurs' using errcode = '42501'; end if;
  if coalesce(trim(p_motif), '') = '' then perform refuser('Indiquez pourquoi la visite est annulée.'); end if;
  update interventions set statut = 'annulee', motif_annulation = trim(p_motif), maj_at = now() where id = p_id and termine_at is null and statut in ('en_route','sur_site') returning * into i;
  if not found then perform refuser('Seule une visite non terminée peut être annulée.'); end if;
  insert into intervention_historique (intervention_id, par, action, details) values (p_id, auth.uid(), 'statut', jsonb_build_object('apres', 'annulee', 'motif', trim(p_motif)));
  if i.type = 'curatif' then perform recalculer_appel(i.appel_id); end if;
  perform notifier(i.technicien_id, 'annulee', 'Visite annulée par le bureau', (select code from dab where id = i.dab_id) || ' : ' || trim(p_motif), 'annulee:' || p_id, i.appel_id, p_id);
end $$;

create function renvoyer_intervention(p_id uuid, p_motif text) returns void language plpgsql security definer set search_path = public as $$
declare i interventions;
begin
  if not est_superviseur() then raise exception 'Réservé aux superviseurs' using errcode = '42501'; end if;
  if coalesce(trim(p_motif), '') = '' then perform refuser('Dites au technicien ce qu''il doit corriger.'); end if;
  update interventions set statut = 'renvoyee', motif_renvoi = trim(p_motif), maj_at = now() where id = p_id and statut = 'terminee' returning * into i;
  if not found then perform refuser('Seule une fiche terminée peut être renvoyée.'); end if;
  insert into intervention_historique (intervention_id, par, action, details) values (p_id, auth.uid(), 'statut', jsonb_build_object('avant', 'terminee', 'apres', 'renvoyee', 'motif', trim(p_motif)));
  perform notifier(i.technicien_id, 'renvoyee', 'Fiche à corriger', (select code from dab where id = i.dab_id) || ' : ' || trim(p_motif), 'renvoi:' || p_id || ':' || extract(epoch from now())::bigint, i.appel_id, p_id);
end $$;

-- ───────── Préventif ─────────
create function periode_courante(p_frequence text, p_jour date default (now() at time zone 'Africa/Brazzaville')::date) returns date
language sql stable set search_path = public as $$
  select date_trunc(case p_frequence when 'mensuel' then 'month' else 'quarter' end, p_jour::timestamp)::date
$$;

create function releve_dans_periode(p_dab uuid, p_debut date) returns boolean language sql stable security definer set search_path = public as $$
  select membre_equipe() and exists (select 1 from fiches where dab_id = p_dab and statut = 'validee' and (arrivee_at at time zone 'Africa/Brazzaville')::date >= p_debut)
$$;

create view v_preventifs with (security_invoker = true) as
select d.id as dab_id, d.code as dab_code, d.marque, d.modele, coalesce(d.ville, s.ville) as ville, s.nom as agence, b.code as banque_code, c.preventif as frequence,
  pc.debut as periode, (pc.debut + case c.preventif when 'mensuel' then interval '1 month' else interval '3 months' end - interval '1 day')::date as periode_fin,
  p.date_prevue, p.technicien_id,
  case when f.statut = 'validee' or r.ok then 'fait' when f.statut = 'terminee' then 'a_valider' when f.id is not null then 'en_cours' when p.id is not null then 'planifie' else 'du' end as etat,
  f.id as intervention_id
from dab d join sites s on s.id = d.site_id join banques b on b.id = s.banque_id
join contrats c on c.banque_id = b.id and c.actif and c.preventif <> 'aucun'
cross join lateral (select periode_courante(c.preventif) as debut) pc
left join preventifs p on p.dab_id = d.id and p.periode = pc.debut
left join lateral (select i.id, i.statut from interventions i where i.dab_id = d.id and i.type = 'preventif' and i.statut <> 'annulee' and (i.arrivee_at at time zone 'Africa/Brazzaville')::date >= pc.debut
  order by array_position(array['validee','terminee','renvoyee','sur_site','en_route'], i.statut) limit 1) f on true
-- une fiche validée du relevé Wincor vaut préventif
left join lateral (select releve_dans_periode(d.id, pc.debut) as ok) r on true
where d.actif;

create function planifier_preventif(p_dab uuid, p_date date, p_technicien uuid) returns void language plpgsql security definer set search_path = public as $$
declare f text;
begin
  if not est_superviseur() then raise exception 'Réservé aux superviseurs' using errcode = '42501'; end if;
  select c.preventif into f from dab d join sites s on s.id = d.site_id join contrats c on c.banque_id = s.banque_id where d.id = p_dab;
  if f is null or f = 'aucun' then perform refuser('Le contrat de cette banque ne prévoit pas de préventif.'); end if;
  if p_technicien is not null and not exists (select 1 from profils where id = p_technicien and actif and 'technicien' = any(roles)) then perform refuser('Choisissez un technicien actif.'); end if;
  insert into preventifs (dab_id, periode, date_prevue, technicien_id, cree_par) values (p_dab, periode_courante(f, coalesce(p_date, (now() at time zone 'Africa/Brazzaville')::date)), p_date, p_technicien, auth.uid())
  on conflict (dab_id, periode) do update set date_prevue = excluded.date_prevue, technicien_id = excluded.technicien_id;
  perform notifier(p_technicien, 'preventif', 'Préventif à faire', (select code from dab where id = p_dab) || coalesce(' le ' || to_char(p_date, 'DD/MM'), ''), 'preventif:' || p_dab || ':' || coalesce(p_date::text, ''));
end $$;

create function clore_travail(p_id uuid, p_statut text) returns void language plpgsql security definer set search_path = public as $$
begin
  if not est_superviseur() then raise exception 'Réservé aux superviseurs' using errcode = '42501'; end if;
  if p_statut not in ('fait','abandonne') then perform refuser('Statut inconnu'); end if;
  update travaux set statut = p_statut, clos_par = auth.uid(), clos_at = now() where id = p_id and statut = 'a_faire';
end $$;
-- Reprise du relevé Wincor : points NOK et pièces à prévoir des fiches validées. Relançable.
create function reprendre_releve() returns int language plpgsql security definer set search_path = public as $$
declare n int; m int;
begin
  if not est_superviseur() then raise exception 'Réservé aux superviseurs' using errcode = '42501'; end if;
  insert into travaux (dab_id, libelle, origine) select f.dab_id, c.libelle || coalesce(' : ' || r.commentaire, ''), 'releve:' || f.id || ':' || r.item_id
    from fiches f join reponses_checklist r on r.fiche_id = f.id join checklist_items c on c.id = r.item_id where f.statut = 'validee' and r.valeur = 'NOK' on conflict (origine) do nothing;
  get diagnostics n = row_count;
  insert into travaux (dab_id, libelle, origine) select f.dab_id, format('Pièce à prévoir : %s x%s (%s)', coalesce(a.designation, p.pn_libre, p.pn), p.quantite, p.module), 'releve-piece:' || p.id
    from fiches f join pieces_a_prevoir p on p.fiche_id = f.id left join articles a on a.pn = p.pn where f.statut = 'validee' on conflict (origine) do nothing;
  get diagnostics m = row_count;
  return n + m;
end $$;

-- ───────── Alertes de délai : calculées par le serveur (pg_cron), même si personne n'a l'application ouverte ─────────
create function verifier_delais() returns void language plpgsql security definer set search_path = public as $$
declare a record; seuil numeric := param_num('alerte_delai_pourcent', 70); k text; pct numeric; t record;
begin
  for a in select ap.*, d.code, ecoule_s(ap.id, now()) as e from appels ap join dab d on d.id = ap.dab_id
           where ap.statut in ('recu','pris','en_cours') and not exists (select 1 from appel_attentes w where w.appel_id = ap.id and w.fin is null) loop
    foreach k in array array['arrivee','remise'] loop
      continue when k = 'arrivee' and a.premiere_arrivee_at is not null;
      pct := 100 * a.e / (3600 * greatest(0.01, case k when 'arrivee' then a.cible_arrivee_h else a.cible_remise_h end));
      if pct >= 100 then
        perform notifier_superviseurs('delai_depasse', case k when 'arrivee' then 'Délai d''arrivée dépassé' else 'Délai de remise en service dépassé' end, a.code, 'd100:' || k || ':' || a.id, a.id);
        perform notifier(a.technicien_id, 'delai_depasse', case k when 'arrivee' then 'Délai d''arrivée dépassé' else 'Délai de remise en service dépassé' end, a.code, 'd100:' || k || ':' || a.id, a.id);
      elsif pct >= seuil then
        perform notifier_superviseurs('delai_proche', case k when 'arrivee' then 'Délai d''arrivée bientôt dépassé' else 'Remise en service bientôt en retard' end, a.code, 'd70:' || k || ':' || a.id, a.id);
        perform notifier(a.technicien_id, 'delai_proche', case k when 'arrivee' then 'Délai d''arrivée bientôt dépassé' else 'Remise en service bientôt en retard' end, a.code, 'd70:' || k || ':' || a.id, a.id);
      end if;
    end loop;
    if a.priorite = 'critique' and a.technicien_id is null and a.saisi_at < now() - make_interval(mins => param_num('critique_non_pris_minutes', 15)::int) then
      perform notifier_superviseurs('critique_non_pris', 'Appel critique non pris', a.code, 'nonpris:' || a.id, a.id); end if;
  end loop;
  for t in select technicien_id, count(*) n, min(depuis) d from pieces_serie where statut = 'a_retourner' and technicien_id is not null
           and depuis < now() - make_interval(days => param_num('retour_piece_jours', 7)::int) group by technicien_id loop
    perform notifier(t.technicien_id, 'retour', 'Pièces à rapporter au bureau', t.n || ' pièce(s) en retard', 'retour:' || to_char(now(), 'IYYY-IW'));
  end loop;
end $$;
-- Filet : le Bureau d'un superviseur la lance aussi toutes les 5 minutes (chaque alerte n'est créée qu'une fois).
create function controler_delais() returns void language plpgsql security definer set search_path = public as $$
begin if est_superviseur() then perform verifier_delais(); end if; end $$;
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    -- Un refus de pg_cron ne doit pas empêcher la mise en service : le Bureau vérifie aussi les délais quand il est ouvert.
    begin
      create extension if not exists pg_cron with schema pg_catalog;
      perform cron.schedule('gbm-verifier-delais', '*/5 * * * *', 'select public.verifier_delais()');
    exception when others then raise warning 'pg_cron non activé : %', sqlerrm; end;
  end if;
end $$;
