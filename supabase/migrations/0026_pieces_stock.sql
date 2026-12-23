-- 0026 : pièces et stock, administration (import, fusion de DAB), indicateurs, droits d'exécution de 0025 et 0026.

create function tracer(p_op uuid, p_type text, p_pn text, p_piece uuid, p_qte int, p_tech uuid, p_dab uuid, p_inter uuid, p_comm text, p_anomalie text default null) returns void
language sql security definer set search_path = public as $$
  insert into mouvements (operation, type, pn, piece_id, quantite, technicien_id, dab_id, intervention_id, commentaire, anomalie)
  values (p_op, p_type, p_pn, p_piece, p_qte, p_tech, p_dab, p_inter, p_comm, p_anomalie)
$$;
create function bouger_quantite(p_pn text, p_tech uuid, p_delta int) returns void language sql security definer set search_path = public as $$
  insert into stock_quantites (pn, technicien_id, quantite) values (p_pn, p_tech, p_delta)
  on conflict (pn, technicien_id) do update set quantite = stock_quantites.quantite + excluded.quantite
$$;

-- Effet d'une fiche terminée sur les pièces. Jamais bloquant : ce qui surprend est marqué « à régulariser ».
create function appliquer_pieces(p_id uuid) returns void language plpgsql security definer set search_path = public as $$
declare i interventions; l intervention_pieces; a articles; x pieces_serie; v_sn text; v_pn text; an text; v_autre text;
begin
  select * into i from interventions where id = p_id;
  for l in select * from intervention_pieces where intervention_id = p_id and applique_at is null order by id for update loop
    an := null; a := null;
    -- Pose
    if l.pose_pn is not null then
      select * into a from articles where pn = l.pose_pn;
      if a.pn is null then an := 'Référence absente du catalogue'; end if;
      if a.pn is not null and not a.serialise then
        if coalesce((select quantite from stock_quantites where pn = a.pn and technicien_id = i.technicien_id), 0) < l.pose_quantite then
          an := 'Quantité posée supérieure à ce que le technicien avait en sa possession'; end if;
        perform bouger_quantite(a.pn, i.technicien_id, -l.pose_quantite);
        perform tracer(l.id, 'pose', a.pn, null, l.pose_quantite, i.technicien_id, i.dab_id, p_id, null, an);
      else
        x := null;
        if cle_sn(l.pose_sn) is not null then
          select * into x from pieces_serie where sn_cle = cle_sn(l.pose_sn) and (cle_sn(pn) = cle_sn(l.pose_pn) or technicien_id = i.technicien_id) order by (cle_sn(pn) = cle_sn(l.pose_pn)) desc limit 1 for update;
        end if;
        if x.id is null then
          an := coalesce(an, case when cle_sn(l.pose_sn) is null then 'Pièce posée sans numéro de série' else 'Pièce posée inconnue du stock' end);
          insert into pieces_serie (pn, sn, statut, dab_id, a_regulariser, depuis) values (l.pose_pn, coalesce(l.pose_sn, 'SANS-NUMERO-' || upper(left(l.id::text, 8))), 'installee', i.dab_id, an, coalesce(i.termine_at, now())) returning * into x;
        elsif x.depuis > coalesce(i.termine_at, now()) and x.statut not in ('en_stock','chez_technicien') then
          an := 'Pose reçue après un mouvement plus récent de cette pièce';  -- fiches hors ligne arrivées dans le désordre
        else
          if l.source = 'autre_dab' then
            if x.dab_id is distinct from l.source_dab_id then an := 'Prélevée sur un DAB où elle n''était pas enregistrée'; end if;
            perform tracer(l.id, 'prelevement', x.pn, x.id, 1, i.technicien_id, l.source_dab_id, p_id, 'Prélevée pour un autre DAB', null);
          elsif x.statut = 'chez_technicien' and x.technicien_id = i.technicien_id then null;
          elsif x.statut = 'chez_technicien' then an := 'Pièce sortie au nom de ' || coalesce((select nom from profils where id = x.technicien_id), '?');
          elsif x.statut = 'en_stock' then an := 'Posée sans sortie enregistrée au magasin';
          elsif x.statut = 'installee' and x.dab_id = i.dab_id then an := 'Déjà installée sur ce DAB';
          elsif x.statut = 'installee' then an := 'Déjà installée sur ' || coalesce((select code from dab where id = x.dab_id), 'un autre DAB');
          else an := 'Posée alors que son état était : ' || x.statut; end if;
          update pieces_serie set statut = 'installee', dab_id = i.dab_id, technicien_id = null, a_regulariser = an, depuis = coalesce(i.termine_at, now()) where id = x.id;
        end if;
        perform tracer(l.id, 'pose', x.pn, x.id, 1, i.technicien_id, i.dab_id, p_id, null, an);
      end if;
    end if;
    -- Retrait : la pièce est due par le technicien de la fiche
    if l.retrait_sn is not null or l.retrait_illisible then
      v_autre := null; x := null;
      v_pn := coalesce(l.retrait_pn, l.pose_pn, 'INCONNU');
      v_sn := coalesce(case when not l.retrait_illisible then l.retrait_sn end, 'ILLISIBLE-' || upper(left(l.id::text, 8)));
      select * into x from pieces_serie where sn_cle = cle_sn(v_sn) and (cle_sn(pn) = cle_sn(v_pn) or (statut = 'installee' and dab_id = i.dab_id)) order by (cle_sn(pn) = cle_sn(v_pn)) desc limit 1 for update;
      if x.id is null then
        if l.retrait_illisible then v_autre := 'Numéro de série illisible'; end if;
        insert into pieces_serie (pn, sn, statut, etat, technicien_id, a_regulariser, depuis) values (v_pn, v_sn, 'a_retourner', 'defectueux', i.technicien_id, v_autre, coalesce(i.termine_at, now())) returning * into x;
      elsif x.depuis > coalesce(i.termine_at, now()) and not (x.statut = 'installee' and x.dab_id = i.dab_id) then
        v_autre := 'Retrait reçu après un mouvement plus récent de cette pièce';  -- pas de dette : elle est déjà ailleurs
      else
        if x.statut = 'installee' and x.dab_id is distinct from i.dab_id then v_autre := 'Retirée d''un DAB où elle n''était pas enregistrée';
        elsif x.statut <> 'installee' then v_autre := 'Retirée alors que son état était : ' || x.statut; end if;
        update pieces_serie set statut = 'a_retourner', etat = 'defectueux', dab_id = null, technicien_id = i.technicien_id, a_regulariser = v_autre, depuis = coalesce(i.termine_at, now()) where id = x.id;
      end if;
      perform tracer(l.id, 'retrait', x.pn, x.id, 1, i.technicien_id, i.dab_id, p_id, null, v_autre);
      an := concat_ws(' ; ', an, v_autre);
    elsif l.pose_pn is null then an := 'Pièce retirée sans numéro : dette non enregistrée';
    end if;
    update intervention_pieces set applique_at = now(), anomalie = nullif(an, ''),
      facturable = l.pose_pn is not null and (coalesce(a.categorie = 'consommable', false) or coalesce(i.diagnostic->>'cause', '') in ('vandalisme','electrique')) where id = l.id;
  end loop;
end $$;

-- ───────── Magasin ─────────
create function exiger_magasin() returns void language plpgsql stable security definer set search_path = public as $$
begin if not est_magasin() then raise exception 'Réservé au magasin' using errcode = '42501'; end if; end $$;

create function creer_article(p jsonb) returns text language plpgsql security definer set search_path = public as $$
declare v text := trim(p->>'pn'); v_proche text;
begin
  if not (est_magasin() or est_superviseur()) then raise exception 'Réservé au magasin et aux superviseurs' using errcode = '42501'; end if;
  if cle_sn(v) is null then perform refuser('Indiquez la référence (PN).'); end if;
  select pn into v_proche from articles where cle_sn(pn) = cle_sn(v) limit 1;
  if v_proche is not null then perform refuser('Cette référence existe déjà : ' || v_proche); end if;
  insert into articles (pn, designation, categorie, serialise, reparable, sensible, seuil_min)
  values (v, nullif(trim(p->>'designation'), ''), coalesce(p->>'categorie', 'non_classe'), coalesce((p->>'serialise')::boolean, coalesce(p->>'categorie', '') <> 'consommable'), coalesce((p->>'reparable')::boolean, coalesce(p->>'categorie', '') <> 'consommable'), coalesce((p->>'sensible')::boolean, false), coalesce((p->>'seuil_min')::int, 0));
  return v;
end $$;

-- Personne ne reçoit une pièce qui est à son nom, quels que soient ses rôles (décision du 23/12/2026).
create function pas_pour_soi(p_tech uuid) returns void language plpgsql stable security definer set search_path = public as $$
begin if p_tech = auth.uid() then perform refuser('Cette pièce est à votre nom : une autre personne du magasin doit la recevoir.'); end if; end $$;

-- Entrée au magasin : livraison d'un fournisseur ou comptage d'inventaire. Un numéro de série par unité.
create function receptionner(p jsonb) returns int language plpgsql security definer set search_path = public as $$
declare v_op uuid := (p->>'operation')::uuid; a articles; s text; x pieces_serie; n int := 0; inv boolean := coalesce(p->>'origine', '') = 'inventaire'; v_etat text := coalesce(p->>'etat', 'neuf'); v_st text;
begin
  perform exiger_magasin();
  if v_op is null then perform refuser('Identifiant de geste manquant'); end if;
  if exists (select 1 from mouvements where operation = v_op) then return 0; end if;
  select * into a from articles where pn = p->>'pn';
  if a.pn is null then perform refuser('Référence absente du catalogue : ajoutez-la d''abord.'); end if;
  if not a.serialise then
    n := coalesce((p->>'quantite')::int, 0);
    if n <= 0 then perform refuser('Indiquez la quantité.'); end if;
    perform bouger_quantite(a.pn, null, n);
    perform tracer(v_op, case when inv then 'inventaire' else 'reception' end, a.pn, null, n, null, null, null, p->>'commentaire');
    return n;
  end if;
  v_st := case when v_etat <> 'defectueux' then 'en_stock' when a.sensible then 'a_detruire' else 'retournee' end;
  if jsonb_array_length(coalesce(p->'sns', '[]')) = 0 then perform refuser('Scannez au moins un numéro de série.'); end if;
  for s in select distinct on (cle_sn(v)) trim(v) from jsonb_array_elements_text(p->'sns') v where cle_sn(v) is not null loop
    select * into x from pieces_serie where cle_sn(pn) = cle_sn(a.pn) and sn_cle = cle_sn(s) for update;
    if x.id is not null and not inv then perform refuser('Le numéro ' || s || ' est déjà enregistré (' || x.statut || ').'); end if;
    -- le numéro suffit : la même pièce peut être à son nom sous une autre référence
    if x.technicien_id = auth.uid() or (x.id is null and exists (select 1 from pieces_serie where sn_cle = cle_sn(s) and technicien_id = auth.uid())) then perform refuser('Le numéro ' || s || ' est à votre nom : une autre personne du magasin doit recevoir cette pièce.'); end if;
    -- sinon un technicien-magasinier recevrait la pièce qu'il vient de démonter, avant l'arrivée de sa fiche
    if x.id is null and v_etat = 'defectueux' and role_saisie('technicien') then perform refuser('Le numéro ' || s || ' est inconnu : passez par « Retour » et indiquez qui rapporte la pièce.'); end if;
    if x.id is not null and x.statut = 'installee' then perform refuser('Le numéro ' || s || ' est enregistré comme installé sur un DAB.'); end if;
    if x.id is not null and x.statut in ('rebut','perdue','detruite') and not a_role('admin') then perform refuser('Le numéro ' || s || ' est sorti du parc (' || x.statut || ') : un administrateur doit le remettre en stock.'); end if;
    continue when x.id is not null and x.statut = v_st and x.etat = v_etat;  -- déjà compté : rien à faire
    if x.id is not null then
      update pieces_serie set statut = v_st, etat = v_etat, technicien_id = null, dab_id = null, a_regulariser = null, depuis = now() where id = x.id;
    else
      insert into pieces_serie (pn, sn, statut, etat) values (a.pn, s, v_st, v_etat) returning * into x;
    end if;
    perform tracer(v_op, case when inv then 'inventaire' else 'reception' end, a.pn, x.id, 1, null, null, null, p->>'commentaire');
    n := n + 1;
  end loop;
  return n;
end $$;

create function sortir_piece(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v_op uuid := (p->>'operation')::uuid; v_tech uuid := (p->>'technicien_id')::uuid; x pieces_serie; a articles; q int := coalesce((p->>'quantite')::int, 1); d demandes_pieces;
begin
  perform exiger_magasin();
  if v_op is null then perform refuser('Identifiant de geste manquant'); end if;
  if exists (select 1 from mouvements where operation = v_op) then return; end if;
  if not exists (select 1 from profils where id = v_tech and actif and 'technicien' = any(roles)) then perform refuser('Choisissez le technicien qui prend la pièce.'); end if;
  if p->>'demande_id' is not null then
    select * into d from demandes_pieces where id = (p->>'demande_id')::uuid for update;
    if d.statut <> 'validee' then perform refuser('Cette demande n''est pas validée par un superviseur.'); end if;
    if d.technicien_id <> v_tech then perform refuser('Cette demande vient d''un autre technicien.'); end if;
  end if;
  if cle_sn(p->>'sn') is not null then
    select * into x from pieces_serie where sn_cle = cle_sn(p->>'sn') and (p->>'pn' is null or pn = p->>'pn') order by (statut = 'en_stock') desc limit 1 for update;
    if x.id is null then perform refuser('Numéro inconnu au magasin : faites d''abord sa réception.'); end if;
    if x.statut <> 'en_stock' then perform refuser('Cette pièce n''est pas disponible (' || x.statut || ').'); end if;
    update pieces_serie set statut = 'chez_technicien', technicien_id = v_tech, appel_id = d.appel_id, depuis = now() where id = x.id;
    perform tracer(v_op, 'sortie', x.pn, x.id, 1, v_tech, null, null, p->>'commentaire');
  else
    select * into a from articles where pn = p->>'pn';
    if a.pn is null then perform refuser('Choisissez la pièce.'); end if;
    if a.serialise then perform refuser('Cette référence se suit par numéro de série : scannez la pièce.'); end if;
    if q <= 0 then perform refuser('Indiquez la quantité.'); end if;
    perform 1 from stock_quantites where pn = a.pn and technicien_id is null for update;
    if coalesce((select quantite from stock_quantites where pn = a.pn and technicien_id is null), 0) < q then perform refuser('Stock insuffisant au magasin.'); end if;
    perform bouger_quantite(a.pn, null, -q);
    perform bouger_quantite(a.pn, v_tech, q);
    perform tracer(v_op, 'sortie', a.pn, null, q, v_tech, null, null, p->>'commentaire');
  end if;
  if d.id is not null then
    update demandes_pieces set servie = servie + case when x.id is not null then 1 else q end, statut = case when servie + case when x.id is not null then 1 else q end >= quantite then 'servie' else statut end where id = d.id;
    perform notifier(v_tech, 'piece_prete', 'Pièce remise', coalesce(d.designation, d.pn), 'servie:' || d.id, d.appel_id);
  end if;
end $$;

-- Retour : solde la dette du technicien
create function retourner_piece(p jsonb) returns text language plpgsql security definer set search_path = public as $$
declare v_op uuid := (p->>'operation')::uuid; x pieces_serie; a articles; v_def boolean := coalesce(p->>'etat', 'defectueux') = 'defectueux'; v_st text; v_tech uuid := (p->>'technicien_id')::uuid; q int := coalesce((p->>'quantite')::int, 1); n int;
begin
  perform exiger_magasin();
  if v_op is null then perform refuser('Identifiant de geste manquant'); end if;
  if exists (select 1 from mouvements where operation = v_op) then return 'deja'; end if;
  perform pas_pour_soi(v_tech);
  if p->>'piece_id' is not null then select * into x from pieces_serie where id = (p->>'piece_id')::uuid for update;
  elsif cle_sn(p->>'sn') is not null then
    select count(*) into n from pieces_serie where sn_cle = cle_sn(p->>'sn') and statut in ('a_retourner','chez_technicien') and (p->>'pn' is null or pn = p->>'pn');
    if n > 1 then perform refuser('Plusieurs pièces portent ce numéro : choisissez la référence.'); end if;
    select * into x from pieces_serie where sn_cle = cle_sn(p->>'sn') and (p->>'pn' is null or pn = p->>'pn') order by (statut in ('a_retourner','chez_technicien')) desc limit 1 for update;
  else
    select * into a from articles where pn = p->>'pn' and not serialise;
    if q <= 0 then perform refuser('Indiquez la quantité.'); end if;
    if a.pn is null or v_tech is null then perform refuser('Scannez la pièce, ou choisissez la référence et le technicien.'); end if;
    if coalesce((select quantite from stock_quantites where pn = a.pn and technicien_id = v_tech), 0) < q then perform refuser('Le technicien n''en a pas autant.'); end if;
    perform bouger_quantite(a.pn, v_tech, -q); perform bouger_quantite(a.pn, null, q);
    perform tracer(v_op, 'retour', a.pn, null, q, v_tech, null, null, p->>'commentaire');
    return 'en_stock';
  end if;
  if x.id is null then
    if p->>'pn' is null then perform refuser('Pièce inconnue : choisissez aussi sa référence pour l''enregistrer.'); end if;
    if v_tech is null and role_saisie('technicien') then perform refuser('Pièce inconnue : indiquez qui rapporte cette pièce.'); end if;
    insert into pieces_serie (pn, sn, statut, etat, technicien_id, a_regulariser) values (p->>'pn', trim(p->>'sn'), 'a_retourner', 'defectueux', v_tech, 'Rapportée sans retrait déclaré') returning * into x;
  elsif x.statut not in ('a_retourner','chez_technicien') then perform refuser('Cette pièce n''est pas attendue au retour (' || x.statut || ').'); end if;
  perform pas_pour_soi(x.technicien_id);
  if x.statut = 'a_retourner' then v_def := true; end if;
  v_st := case when not v_def then 'en_stock' when coalesce((select sensible from articles where pn = x.pn), false) then 'a_detruire' else 'retournee' end;
  update pieces_serie set statut = v_st, etat = case when v_def then 'defectueux' else etat end, technicien_id = null, dab_id = null, appel_id = null, depuis = now() where id = x.id;
  perform tracer(v_op, 'retour', x.pn, x.id, 1, x.technicien_id, null, null, p->>'commentaire', x.a_regulariser);
  return v_st;
end $$;

create function atelier(p_piece uuid, p_action text, p_commentaire text default null) returns void language plpgsql security definer set search_path = public as $$
declare x pieces_serie;
begin
  perform exiger_magasin();
  select * into x from pieces_serie where id = p_piece for update;
  if p_action = 'debut' and x.statut = 'retournee' then update pieces_serie set statut = 'en_reparation', depuis = now() where id = p_piece;
  elsif p_action = 'ok' and x.statut = 'en_reparation' then update pieces_serie set statut = 'en_stock', etat = 'repare', a_regulariser = null, depuis = now() where id = p_piece;
  elsif p_action = 'detruire' and x.statut = 'a_detruire' then
    if coalesce(trim(p_commentaire), '') = '' then perform refuser('Indiquez le nom du témoin de la destruction.'); end if;
    update pieces_serie set statut = 'detruite', depuis = now() where id = p_piece;
  else perform refuser('Ce geste n''est pas possible dans l''état actuel de la pièce.'); end if;
  perform tracer(gen_random_uuid(), 'atelier_' || p_action, x.pn, x.id, 1, null, null, null, p_commentaire);
end $$;

create function regulariser(p_piece uuid, p_commentaire text) returns void language plpgsql security definer set search_path = public as $$
declare x pieces_serie;
begin
  if not (est_magasin() or est_superviseur()) then raise exception 'Réservé au magasin et aux superviseurs' using errcode = '42501'; end if;
  if coalesce(trim(p_commentaire), '') = '' then perform refuser('Expliquez ce qui a été vérifié.'); end if;
  select * into x from pieces_serie where id = p_piece for update;
  if x.a_regulariser is null then return; end if;
  update pieces_serie set a_regulariser = null where id = p_piece;
  perform tracer(gen_random_uuid(), 'regularisation', x.pn, x.id, 1, x.technicien_id, x.dab_id, null, trim(p_commentaire), x.a_regulariser);
end $$;

create function proposer(p jsonb) returns uuid language plpgsql security definer set search_path = public as $$
declare v uuid; x pieces_serie;
begin
  if not (est_magasin() or est_superviseur()) then raise exception 'Réservé au magasin et aux superviseurs' using errcode = '42501'; end if;
  if coalesce(trim(p->>'motif'), '') = '' then perform refuser('Indiquez le motif.'); end if;
  if p->>'type' = 'ecart' then
    if not exists (select 1 from articles where pn = p->>'pn' and not serialise) or coalesce((p->>'ecart')::int, 0) = 0 then perform refuser('Indiquez une référence suivie en quantité et un écart non nul.'); end if;
    insert into propositions (type, pn, ecart, motif, propose_par) values ('ecart', p->>'pn', (p->>'ecart')::int, trim(p->>'motif'), auth.uid()) returning id into v;
  else
    select * into x from pieces_serie where id = (p->>'piece_id')::uuid;
    if x.id is null or x.statut in ('rebut','perdue','detruite') then perform refuser('Pièce introuvable ou déjà sortie du parc.'); end if;
    if exists (select 1 from propositions where piece_id = x.id and statut = 'proposee') then perform refuser('Une proposition attend déjà une décision pour cette pièce.'); end if;
    insert into propositions (type, piece_id, pn, motif, propose_par) values (p->>'type', x.id, x.pn, trim(p->>'motif'), auth.uid()) returning id into v;
  end if;
  perform notifier_superviseurs('proposition', 'Décision à prendre', case p->>'type' when 'rebut' then 'Mise au rebut' when 'perte' then 'Pièce perdue' else 'Écart d''inventaire' end || ' : ' || coalesce(x.pn, p->>'pn'), 'prop:' || v);
  return v;
end $$;

create function decider_proposition(p_id uuid, p_ok boolean) returns void language plpgsql security definer set search_path = public as $$
declare o propositions; x pieces_serie;
begin
  if not est_superviseur() then raise exception 'Réservé aux superviseurs' using errcode = '42501'; end if;
  select * into o from propositions where id = p_id for update;
  if o.statut is distinct from 'proposee' then perform refuser('Cette proposition est déjà décidée.'); end if;
  if o.propose_par = auth.uid() then perform refuser('Vous avez fait cette proposition : une autre personne doit décider.'); end if;
  if o.piece_id is not null then
    select * into x from pieces_serie where id = o.piece_id for update;
    if x.technicien_id = auth.uid() then perform refuser('Cette pièce est à votre nom : une autre personne doit décider.'); end if;
  end if;
  update propositions set statut = case when p_ok then 'approuvee' else 'refusee' end, decide_par = auth.uid(), decide_at = now() where id = p_id;
  if not p_ok then return; end if;
  if o.type = 'ecart' then perform bouger_quantite(o.pn, null, o.ecart); perform tracer(p_id, 'ecart', o.pn, null, o.ecart, null, null, null, o.motif);
  else
    update pieces_serie set statut = case o.type when 'rebut' then 'rebut' else 'perdue' end, technicien_id = null, dab_id = null, a_regulariser = null, depuis = now() where id = o.piece_id;
    perform tracer(p_id, o.type, o.pn, o.piece_id, 1, x.technicien_id, x.dab_id, null, o.motif);
  end if;
end $$;

-- ───────── Demandes de pièces ─────────
create function demander_piece(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v uuid := (p->>'id')::uuid;
begin
  if not role_saisie('technicien') then raise exception 'Réservé aux techniciens' using errcode = '42501'; end if;
  if coalesce(trim(p->>'pn'), trim(p->>'designation'), '') = '' then perform refuser('Indiquez la pièce.'); end if;
  insert into demandes_pieces (id, technicien_id, appel_id, pn, designation, quantite, commentaire, demande_at)
  values (v, auth.uid(), (p->>'appel_id')::uuid, nullif(trim(p->>'pn'), ''), nullif(trim(p->>'designation'), ''), coalesce((p->>'quantite')::int, 1), nullif(trim(p->>'commentaire'), ''), least(coalesce((p->>'demande_at')::timestamptz, now()), now()))
  on conflict (id) do nothing;
  if found then perform notifier_superviseurs('demande_piece', 'Pièce demandée', (select nom from profils where id = auth.uid()) || ' : ' || coalesce(nullif(trim(p->>'designation'), ''), p->>'pn'), 'demande:' || v, (p->>'appel_id')::uuid); end if;
end $$;
create function decider_demande(p_id uuid, p_ok boolean, p_motif text default null) returns void language plpgsql security definer set search_path = public as $$
declare d demandes_pieces;
begin
  if not est_superviseur() then raise exception 'Réservé aux superviseurs' using errcode = '42501'; end if;
  if not p_ok and coalesce(trim(p_motif), '') = '' then perform refuser('Expliquez le refus au technicien.'); end if;
  select * into d from demandes_pieces where id = p_id for update;
  if d.statut is distinct from 'demandee' then perform refuser('Cette demande est déjà traitée.'); end if;
  if d.technicien_id = auth.uid() then perform refuser('C''est votre demande : une autre personne doit la valider.'); end if;
  update demandes_pieces set statut = case when p_ok then 'validee' else 'refusee' end, decide_par = auth.uid(), decide_at = now(), motif = nullif(trim(p_motif), '') where id = p_id;
  perform notifier(d.technicien_id, 'demande_decidee', case when p_ok then 'Demande de pièce acceptée' else 'Demande de pièce refusée' end, coalesce(d.designation, d.pn) || coalesce(' : ' || nullif(trim(p_motif), ''), ''), 'decision:' || p_id, d.appel_id);
end $$;

create view v_stock with (security_invoker = true) as
select a.pn, a.designation, a.categorie, a.serialise, a.reparable, a.sensible, a.seuil_min, a.actif,
  case when a.serialise then coalesce(s.stock, 0) else coalesce(qm.q, 0) end::int as en_stock,
  case when a.serialise then coalesce(s.techs, 0) else coalesce(qt.q, 0) end::int as chez_techniciens,
  coalesce(s.a_retourner, 0)::int as a_retourner, coalesce(s.atelier, 0)::int as atelier
from articles a
left join (select pn, count(*) filter (where statut = 'en_stock') stock, count(*) filter (where statut = 'chez_technicien') techs,
    count(*) filter (where statut = 'a_retourner') a_retourner, count(*) filter (where statut in ('retournee','en_reparation')) atelier from pieces_serie group by pn) s on s.pn = a.pn
left join (select pn, quantite q from stock_quantites where technicien_id is null) qm on qm.pn = a.pn
left join (select pn, sum(quantite) q from stock_quantites where technicien_id is not null group by pn) qt on qt.pn = a.pn;

-- ───────── Administration ─────────
create function fusionner_dab(p_garde uuid, p_doublon uuid) returns void language plpgsql security definer set search_path = public as $$
declare g dab; x dab;
begin
  if not a_role('admin') then raise exception 'Réservé à l''administrateur' using errcode = '42501'; end if;
  select * into g from dab where id = p_garde; select * into x from dab where id = p_doublon for update;
  if g.id is null or x.id is null or g.id = x.id then perform refuser('Choisissez deux DAB différents.'); end if;
  if exists (select 1 from fiches where dab_id = p_doublon and statut <> 'validee') or exists (select 1 from interventions where dab_id = p_doublon and statut not in ('validee','annulee')) then
    perform refuser('Une fiche non validée utilise encore le doublon : validez-la avant de fusionner.'); end if;
  update fiches set dab_id = p_garde where dab_id = p_doublon;
  update appels set dab_id = p_garde where dab_id = p_doublon;
  update interventions set dab_id = p_garde where dab_id = p_doublon;
  update intervention_pieces set source_dab_id = p_garde where source_dab_id = p_doublon;
  update pieces_serie set dab_id = p_garde where dab_id = p_doublon;
  update travaux set dab_id = p_garde where dab_id = p_doublon;
  delete from preventifs where dab_id = p_doublon;
  update dab set numero_serie = coalesce(numero_serie, x.numero_serie), modele = coalesce(modele, x.modele), marque = coalesce(marque, x.marque), identifiant_banque = coalesce(identifiant_banque, x.identifiant_banque),
    site_id = coalesce(site_id, x.site_id) where id = p_garde;
  update dab_fusionnes set nouveau = p_garde where nouveau = p_doublon;
  insert into dab_fusionnes (ancien, nouveau) values (p_doublon, p_garde);
  delete from dab where id = p_doublon;
end $$;

-- « N/A », « 0 », « X », « inconnu »… ne sont pas des numéros.
create function numero_utile(s text) returns text language sql immutable set search_path = public as $$
  select case when cle_sn(s) is null or cle_sn(s) ~ '^(0+|X+|NA|N|NC|ND|RAS|SN|AUCUN|INCONNU|NEANT|NANT|VIDE|TBD|NULL)$' then null else trim(s) end
$$;
-- Import en masse. simuler = true : dit ce qui se passerait, sans rien écrire. Une ligne fausse n'empêche pas les autres.
create function importer(p_type text, p_lignes jsonb, p_simuler boolean) returns table (ligne int, etat text, message text)
language plpgsql security definer set search_path = public as $$
declare l jsonb; n int := 0; v text; v_id uuid; v_b banques; v_cumul jsonb := '{}'; v_rangs jsonb := '{}'; v_q int; v_avant int; v_cle text; v_site uuid; v_n int; v_vus text[] := '{}'; v_pris uuid[] := '{}'; v_d dab;
begin
  if not a_role('admin') then raise exception 'Accès refusé' using errcode = '42501'; end if;
  if p_type not in ('dab','articles','stock') then perform refuser('Type d''import inconnu'); end if;
  for l in select * from jsonb_array_elements(p_lignes) loop
    n := n + 1; ligne := n; etat := 'ok'; message := null;
    begin
      if p_type = 'dab' then
        select * into v_b from banques where upper(code) = upper(trim(l->>'banque')) or lower(nom) = lower(trim(l->>'banque')) limit 1;
        if v_b.id is null then perform refuser('Banque inconnue : ' || coalesce(l->>'banque', 'vide')); end if;
        l := l || jsonb_build_object('numero_serie', numero_utile(l->>'numero_serie'), 'identifiant_banque', numero_utile(l->>'identifiant_banque'));
        if 'sn:' || cle_sn(l->>'numero_serie') = any(v_vus) then perform refuser('Numéro de série déjà donné plus haut dans le fichier : ' || (l->>'numero_serie')); end if;
        if 'id:' || v_b.code || cle_sn(l->>'identifiant_banque') = any(v_vus) then perform refuser('Identifiant de la banque déjà donné plus haut dans le fichier : ' || (l->>'identifiant_banque')); end if;
        v_vus := v_vus || array_remove(array['sn:' || cle_sn(l->>'numero_serie'), 'id:' || v_b.code || cle_sn(l->>'identifiant_banque')], null);
        select id into v_site from sites where banque_id = v_b.id and lower(trim(nom)) = lower(trim(l->>'agence')) and lower(coalesce(ville, '')) = lower(trim(l->>'ville')) limit 1;
        -- 1. code ou numéro de série ; 2. identifiant que la banque donne à son terminal ;
        -- 3. ligne sans aucun numéro : un DAB sans numéro de la même agence, de marque et modèle compatibles, pas encore pris par une autre ligne.
        select x.* into v_d from dab x where (cle_sn(l->>'code') is not null and x.code = trim(l->>'code') and x.id <> all(v_pris)) or (cle_sn(l->>'numero_serie') is not null and cle_sn(x.numero_serie) = cle_sn(l->>'numero_serie')) order by (cle_sn(x.numero_serie) = cle_sn(l->>'numero_serie')) desc nulls last limit 1;
        if v_d.id is null and cle_sn(l->>'identifiant_banque') is not null then
          select x.* into v_d from dab x join sites s on s.id = x.site_id where s.banque_id = v_b.id and cle_sn(x.identifiant_banque) = cle_sn(l->>'identifiant_banque') limit 1; end if;
        if v_d.id is null and cle_sn(l->>'numero_serie') is null and cle_sn(l->>'identifiant_banque') is null then
          select x.* into v_d from dab x where x.site_id = v_site and cle_sn(x.numero_serie) is null and cle_sn(x.identifiant_banque) is null and x.id <> all(v_pris)
            and (cle_sn(x.marque) is null or cle_sn(l->>'marque') is null or cle_sn(x.marque) = cle_sn(l->>'marque')) and (cle_sn(x.modele) is null or cle_sn(l->>'modele') is null or cle_sn(x.modele) = cle_sn(l->>'modele'))
            order by (cle_sn(x.marque) is not distinct from cle_sn(l->>'marque')) desc, (cle_sn(x.modele) is not distinct from cle_sn(l->>'modele')) desc, x.code limit 1;
        end if;
        if v_d.id is not null then
          if cle_sn(v_d.numero_serie) <> cle_sn(l->>'numero_serie') then perform refuser(v_d.code || ' est déjà connu avec un autre numéro de série (' || v_d.numero_serie || ') : à vérifier'); end if;
          update dab set identifiant_banque = coalesce(identifiant_banque, nullif(trim(l->>'identifiant_banque'), '')), marque = coalesce(marque, nullif(trim(l->>'marque'), '')),
            modele = coalesce(modele, nullif(trim(l->>'modele'), '')), numero_serie = coalesce(numero_serie, nullif(trim(l->>'numero_serie'), '')) where id = v_d.id;
          v_pris := v_pris || v_d.id;
          etat := 'existe'; message := v_d.code;
        else
          v_cle := v_b.code || '|' || lower(trim(coalesce(l->>'ville', ''))) || '|' || lower(trim(coalesce(l->>'agence', '')));
          v_n := (select count(*) from dab where site_id = v_site) + case when p_simuler then coalesce((v_rangs->>v_cle)::int, 0) else 0 end;
          v_id := gen_random_uuid(); message := creer_dab(l || jsonb_build_object('banque_id', v_b.id, 'id', v_id));
          v_pris := v_pris || v_id; v_rangs := v_rangs || jsonb_build_object(v_cle, coalesce((v_rangs->>v_cle)::int, 0) + 1);
          if cle_sn(l->>'code') is not null and trim(l->>'code') <> message then message := trim(l->>'code') || ' remplacé par ' || message; end if;
          if v_n > 0 then message := message || ' : doublon possible, l''agence a déjà ' || v_n || ' DAB'; end if;
        end if;
      elsif p_type = 'articles' then
        if exists (select 1 from articles where cle_sn(pn) = cle_sn(l->>'pn')) then
          update articles set designation = coalesce(nullif(trim(l->>'designation'), ''), designation), categorie = coalesce(l->>'categorie', categorie), serialise = coalesce((l->>'serialise')::boolean, serialise),
            seuil_min = coalesce((l->>'seuil_min')::int, seuil_min) where cle_sn(pn) = cle_sn(l->>'pn');
          etat := 'existe'; message := 'Mis à jour';
        else message := creer_article(l); end if;
      else
        select pn into v from articles where cle_sn(pn) = cle_sn(l->>'pn') limit 1;
        if v is null then perform refuser('Référence absente du catalogue : ' || coalesce(l->>'pn', 'vide')); end if;
        if not (select serialise from articles where pn = v) then
          -- Quantité comptée : elle REMPLACE celle du magasin, donc réimporter un fichier corrigé ne double rien.
          -- (Deux lignes de la même référence dans un même fichier s'additionnent.)
          v_q := (l->>'quantite')::int;
          if v_q is null then perform refuser('Quantité absente : la ligne n''est pas importée'); end if;
          if v_q < 0 then perform refuser('Quantité négative'); end if;
          v_avant := coalesce((select quantite from stock_quantites where pn = v and technicien_id is null), 0);
          v_n := v_q + coalesce((v_cumul->>v)::int, 0);
          if v_n <> v_avant then perform bouger_quantite(v, null, v_n - v_avant); perform tracer(gen_random_uuid(), 'inventaire', v, null, v_n - v_avant, null, null, null, 'Import Excel');
            message := 'Magasin : ' || v_avant || ' devient ' || v_n;
          else etat := 'existe'; message := 'Déjà à cette quantité'; end if;
          v_cumul := v_cumul || jsonb_build_object(v, v_n);
        elsif exists (select 1 from pieces_serie where cle_sn(pn) = cle_sn(v) and sn_cle = cle_sn(l->>'sn')) then
          etat := 'existe'; message := 'Déjà enregistrée, laissée telle quelle';  -- un fichier ne reprend jamais une pièce à un technicien
        elsif receptionner(jsonb_build_object('operation', gen_random_uuid(), 'origine', 'inventaire', 'pn', v, 'quantite', coalesce((l->>'quantite')::int, 1), 'etat', coalesce(l->>'etat', 'neuf'),
          'sns', case when cle_sn(l->>'sn') is null then '[]'::jsonb else jsonb_build_array(l->>'sn') end)) = 0 then etat := 'existe'; message := 'Déjà en stock'; end if;
      end if;
      -- en simulation, chaque ligne est annulée après l'essai
      if p_simuler then raise exception 'SIMULATION' using errcode = 'P0S01'; end if;
    exception
      when sqlstate 'P0S01' then null;
      when raise_exception or check_violation or unique_violation or invalid_text_representation or not_null_violation or numeric_value_out_of_range or invalid_datetime_format then etat := 'erreur'; message := sqlerrm;
    end;
    return next;
  end loop;
end $$;

create or replace function en_cours_utilisateur(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not a_role('admin') then raise exception 'Réservé à l''administrateur' using errcode = '42501'; end if;
  return jsonb_build_object(
    'fiches_non_validees', (select count(*) from fiches where consultant_id = p_id and statut <> 'validee') + (select count(*) from interventions where technicien_id = p_id and statut not in ('validee','annulee')),
    'appels_ouverts', (select count(*) from appels where technicien_id = p_id and statut in ('pris','en_cours','en_attente')),
    'pieces', (select count(*) from pieces_serie where technicien_id = p_id));
end $$;
create or replace function a_saisi_des_donnees(p_id uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from fiches where consultant_id = p_id)
      or exists (select 1 from dab where cree_par = p_id)
      or exists (select 1 from historique_fiches where par = p_id)
      or exists (select 1 from refus_sync where consultant_id = p_id)
      or exists (select 1 from alertes_traitees where par = p_id)
      or exists (select 1 from appels where p_id in (cree_par, technicien_id))
      or exists (select 1 from interventions where p_id in (technicien_id, valide_par) or p_id = any(accompagnants))
      or exists (select 1 from mouvements where p_id in (par, technicien_id))
      or exists (select 1 from demandes_pieces where p_id in (technicien_id, decide_par))
      or exists (select 1 from propositions where p_id in (propose_par, decide_par))
      or exists (select 1 from preventifs where p_id in (technicien_id, cree_par))
      or exists (select 1 from travaux where clos_par = p_id)
      or exists (select 1 from journal where par = p_id and not (objet = 'profils' and cle = p_id::text))
$$;

-- ───────── Indicateurs ─────────
create function indicateurs(p_debut date, p_fin date) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare d timestamptz := p_debut::timestamp at time zone 'Africa/Brazzaville'; f timestamptz := least((p_fin + 1)::timestamp at time zone 'Africa/Brazzaville', now());
begin
  if not (est_superviseur() or a_role('lecture')) then raise exception 'Réservé aux superviseurs' using errcode = '42501'; end if;
  return (with ap as (
    select a.*, d2.code, b.nom as banque, ecoule_s(a.id, a.premiere_arrivee_at) / 3600 as h_arr, ecoule_s(a.id, a.remis_at) / 3600 as h_rem
    from appels a join dab d2 on d2.id = a.dab_id left join sites s on s.id = d2.site_id left join banques b on b.id = s.banque_id
    where a.appele_at >= d and a.appele_at <= f and a.statut <> 'annule')
  select jsonb_build_object(
    'appels', (select count(*) from ap),
    'ouverts', (select count(*) from ap where statut in ('recu','pris','en_cours','en_attente')),
    'priorites', coalesce((select jsonb_agg(x order by x->>'priorite') from (select jsonb_build_object('priorite', priorite, 'n', count(*),
        'arrivee_h', round(avg(h_arr), 1), 'remise_h', round(avg(h_rem), 1),
        'arrivee_ok', round(100.0 * count(*) filter (where h_arr <= cible_arrivee_h) / nullif(count(h_arr), 0)),
        'remise_ok', round(100.0 * count(*) filter (where h_rem <= cible_remise_h) / nullif(count(h_rem), 0))) x from ap where statut <> 'hors_gbm' group by priorite) q), '[]'),
    'banques', coalesce((select jsonb_agg(x order by (x->>'dispo')::numeric) from (
        select jsonb_build_object('banque', b.nom, 'dab', count(distinct dd.id),
          'dispo', round(100 - 100 * coalesce(sum(arr.reel), 0) / nullif(count(distinct dd.id) * extract(epoch from f - d), 0), 2),
          'dispo_gbm', round(100 - 100 * coalesce(sum(arr.gbm), 0) / nullif(count(distinct dd.id) * extract(epoch from f - d), 0), 2)) x
        from banques b join sites s on s.banque_id = b.id join dab dd on dd.site_id = s.id and dd.actif
        -- Arrêts du DAB dans la période, même commencés avant ; deux appels simultanés ne comptent qu'une fois.
        -- Part de GBM : sans les pannes Hors GBM ni les attentes dues à la banque (l'attente d'une pièce reste à GBM).
        left join lateral (
          select (select sum(extract(epoch from upper(r) - lower(r))) from unnest(t.reel) r) as reel,
                 (select sum(extract(epoch from upper(r) - lower(r))) from unnest(t.gbm - coalesce(t.banque, '{}'::tstzmultirange)) r) as gbm
          from (select range_agg(x.p) as reel, coalesce(range_agg(x.p) filter (where x.statut <> 'hors_gbm'), '{}'::tstzmultirange) as gbm,
                  (select range_agg(tstzrange(w.debut, coalesce(w.fin, f))) from appel_attentes w join appels aw on aw.id = w.appel_id and aw.dab_id = dd.id and aw.a_l_arret
                     join listes l on l.type = 'attente' and l.code = w.motif and l.cote_banque where w.debut < coalesce(w.fin, f)) as banque
                from (select a.statut, tstzrange(greatest(a.appele_at, d), least(coalesce(a.remis_at, a.fin_at, f), f)) as p from appels a
                      where a.dab_id = dd.id and a.a_l_arret and a.statut not in ('annule','sans_suite') and a.appele_at < f and coalesce(a.remis_at, a.fin_at, f) > greatest(a.appele_at, d)) x) t) arr on true
        group by b.nom) q), '[]'),
    'premier_passage', (select round(100.0 * count(*) filter (where v = 1) / nullif(count(*), 0)) from (select (select count(*) from interventions i where i.appel_id = ap.id and i.type = 'curatif' and i.statut <> 'annulee') v from ap where remis_at is not null) q where v > 0),
    'reprises', (select count(*) from ap where reprise_de is not null),
    'hors_gbm', coalesce((select jsonb_agg(jsonb_build_object('motif', m, 'n', n) order by n desc) from (select coalesce(l.libelle, i.resultat_motif, 'Non précisé') m, count(*) n from interventions i left join listes l on l.type = 'hors_gbm' and l.code = i.resultat_motif where i.resultat = 'hors_gbm' and i.statut <> 'annulee' and i.termine_at >= d and i.termine_at < f group by 1) q), '[]'),
    'dab_en_panne', coalesce((select jsonb_agg(jsonb_build_object('dab', code, 'n', n) order by n desc, code) from (select code, count(*) n from ap group by code order by 2 desc limit 10) q), '[]'),
    'pieces', coalesce((select jsonb_agg(jsonb_build_object('pn', pn, 'designation', des, 'n', n) order by n desc, pn) from (select m.pn, max(a.designation) des, sum(m.quantite) n from mouvements m left join articles a on a.pn = m.pn where m.type = 'pose' and m.at >= d and m.at < f group by m.pn order by 3 desc limit 10) q), '[]'),
    'dettes', coalesce((select jsonb_agg(jsonb_build_object('technicien', nom, 'n', n, 'jours', j) order by n desc) from (select p.nom, count(*) n, max(extract(day from now() - x.depuis))::int j from pieces_serie x join profils p on p.id = x.technicien_id where x.statut = 'a_retourner' group by p.nom) q), '[]')));
end $$;

-- ───────── Droits d'exécution ─────────
revoke execute on function param_num(text, numeric), notifications_lues(bigint[]), ecoule_s(uuid, timestamptz), periode_courante(text, date), releve_dans_periode(uuid, date) from public, anon;
revoke execute on function creer_appel(jsonb), prendre_appel(uuid), assigner_appel(uuid, uuid), modifier_appel(uuid, jsonb), terminer_appel(uuid, text, text), fusionner_appels(uuid, uuid), reprendre_appel(uuid, timestamptz), mettre_en_attente(uuid, text) from public, anon;
revoke execute on function creer_dab(jsonb), enregistrer_intervention(jsonb), enregistrer_photo_intervention(jsonb), controle_intervention(uuid), valider_intervention(uuid, boolean), renvoyer_intervention(uuid, text), annuler_visite(uuid, text) from public, anon;
revoke execute on function controler_delais() from public, anon;
revoke execute on function planifier_preventif(uuid, date, uuid), clore_travail(uuid, text), reprendre_releve() from public, anon;
revoke execute on function creer_article(jsonb), receptionner(jsonb), sortir_piece(jsonb), retourner_piece(jsonb), atelier(uuid, text, text), regulariser(uuid, text), proposer(jsonb), decider_proposition(uuid, boolean), demander_piece(jsonb), decider_demande(uuid, boolean, text) from public, anon;
revoke execute on function numero_utile(text) from public, anon, authenticated;
revoke execute on function fusionner_dab(uuid, uuid), importer(text, jsonb, boolean), indicateurs(date, date) from public, anon;
-- Rouages internes : jamais appelables par l'API
revoke execute on function notifier(uuid, text, text, text, text, uuid, uuid), notifier_superviseurs(text, text, text, text, uuid, uuid), cibler_appel(), recalculer_appel(uuid), calculer_code_dab(text, text, text), verifier_delais() from public, anon, authenticated;
revoke execute on function tracer(uuid, text, text, uuid, int, uuid, uuid, uuid, text, text), bouger_quantite(text, uuid, int), pas_pour_soi(uuid), appliquer_pieces(uuid), exiger_magasin() from public, anon, authenticated;
grant execute on function param_num(text, numeric), notifications_lues(bigint[]), ecoule_s(uuid, timestamptz), periode_courante(text, date), releve_dans_periode(uuid, date) to authenticated;
grant execute on function creer_appel(jsonb), prendre_appel(uuid), assigner_appel(uuid, uuid), modifier_appel(uuid, jsonb), terminer_appel(uuid, text, text), fusionner_appels(uuid, uuid), reprendre_appel(uuid, timestamptz), mettre_en_attente(uuid, text) to authenticated;
grant execute on function creer_dab(jsonb), enregistrer_intervention(jsonb), enregistrer_photo_intervention(jsonb), controle_intervention(uuid), valider_intervention(uuid, boolean), renvoyer_intervention(uuid, text), annuler_visite(uuid, text) to authenticated;
grant execute on function controler_delais() to authenticated;
grant execute on function planifier_preventif(uuid, date, uuid), clore_travail(uuid, text), reprendre_releve() to authenticated;
grant execute on function creer_article(jsonb), receptionner(jsonb), sortir_piece(jsonb), retourner_piece(jsonb), atelier(uuid, text, text), regulariser(uuid, text), proposer(jsonb), decider_proposition(uuid, boolean), demander_piece(jsonb), decider_demande(uuid, boolean, text) to authenticated;
grant execute on function fusionner_dab(uuid, uuid), importer(text, jsonb, boolean), indicateurs(date, date) to authenticated;
revoke all on v_appels, v_preventifs, v_stock from public, anon, authenticated;
grant select on v_appels, v_preventifs, v_stock to authenticated;
