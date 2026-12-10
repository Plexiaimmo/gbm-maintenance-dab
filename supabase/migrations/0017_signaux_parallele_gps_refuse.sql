-- Visite douteuse : deux trous laissés par la migration 0015 (relecture du 10 décembre 2026) :
--  * plusieurs DAB d'une même agence relevés « en parallèle » (4 DAB en 35 min) ne sont plus invisibles : on signale
--    quand la plage réelle divisée par le nombre de DAB passe sous le seuil de durée ;
--  * un GPS REFUSÉ par le consultant redevient une raison de doute (le GPS simplement indisponible reste une information).
create or replace view v_fiches_signaux with (security_invoker = true) as
with p as (
  select coalesce((select valeur::int from parametres where cle = 'duree_min_minutes'), 60) as duree_min,
         coalesce((select valeur::int from parametres where cle = 'distance_max_metres'), 300) as dist_max
), base as (
  select f.id, f.consultant_id, f.arrivee_at, f.depart_at, f.arrivee_lat, f.arrivee_lng, f.sans_signature, f.gps_motif,
         d.site_id, s.lat as site_lat, s.lng as site_lng, p.duree_min, p.dist_max
  from fiches f cross join p
  left join dab d on d.id = f.dab_id left join sites s on s.id = d.site_id
), r as (
  select b.id, b.sans_signature,
    array_remove(array[
      case when b.depart_at is not null and extract(epoch from b.depart_at - b.arrivee_at) / 60 < b.duree_min
           then format('Visite de moins de %s min', b.duree_min) end,
      case when b.arrivee_lat is null or b.site_lat is null then null
           when distance_metres(b.arrivee_lat, b.arrivee_lng, b.site_lat, b.site_lng) > b.dist_max
           then format('GPS à %s m du site', round(distance_metres(b.arrivee_lat, b.arrivee_lng, b.site_lat, b.site_lng))) end,
      case when b.arrivee_lat is null and b.gps_motif = 'refuse' then 'GPS refusé par le consultant' end,
      (select case when count(*) >= 2 and extract(epoch from max(g.depart_at) - min(g.arrivee_at)) / 60 / count(*) < b.duree_min
                   then format('%s DAB relevés en %s min dans la même agence', count(*),
                               round(extract(epoch from max(g.depart_at) - min(g.arrivee_at)) / 60)) end
         from (select f2.arrivee_at, f2.depart_at from fiches f2 join dab d2 on d2.id = f2.dab_id
                where b.site_id is not null and b.depart_at is not null and f2.consultant_id = b.consultant_id
                  and d2.site_id = b.site_id and f2.depart_at is not null
                  and (f2.id = b.id or tstzrange(f2.arrivee_at, f2.depart_at, '[]') && tstzrange(b.arrivee_at, b.depart_at, '[]'))) g),
      (select format('Chevauche la visite du DAB %s', d2.code) from fiches f2 join dab d2 on d2.id = f2.dab_id
        where f2.consultant_id = b.consultant_id and f2.id <> b.id
          and (b.site_id is null or d2.site_id is null or d2.site_id <> b.site_id)
          and tstzrange(f2.arrivee_at, coalesce(f2.depart_at, f2.arrivee_at), '[]')
           && tstzrange(b.arrivee_at, coalesce(b.depart_at, b.arrivee_at), '[]')
        order by f2.arrivee_at limit 1),
      case when exists (select 1 from photos ph where ph.fiche_id = b.id and ph.prise_at is not null
             and (ph.prise_at < b.arrivee_at - interval '10 minutes'
                  or ph.prise_at > coalesce(b.depart_at, now()) + interval '10 minutes'))
           then 'Photo prise hors de la visite' end
    ], null) as raisons,
    -- pour information seulement (ne comptent pas dans « douteux »)
    array_remove(array[
      case when b.arrivee_lat is null and b.gps_motif is distinct from 'refuse' then 'GPS absent' end,
      case when b.arrivee_lat is not null and b.site_lat is null then 'GPS non comparable (site sans coordonnées)' end
    ], null) as infos
  from base as b
)
select id as fiche_id,
       cardinality(raisons) > 0 as douteux,
       raisons || infos as raisons,
       sans_signature
from r;
