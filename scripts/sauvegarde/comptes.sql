-- Nombre de lignes de chaque table du schéma public, puis des comptes (auth.users).
-- Une ligne « schéma.table=nombre » par table, triée octet par octet (collation "C", la même partout : la base
-- Supabase et le Postgres de contrôle n'ont pas forcément la même collation par défaut) : la même requête sert à la
-- sauvegarde (base réelle) et à la vérification (base restaurée) ; les deux sorties doivent être identiques.
-- (« order by 1 collate "C" » est refusé par PostgreSQL : on trie la sous-requête par sa colonne nommée.)
-- Usage : psql -X -At -v ON_ERROR_STOP=1 -f comptes.sql
select ligne from (
  select 'public.' || t.table_name || '=' ||
         (xpath('/row/c/text()',
                query_to_xml(format('select count(*) as c from public.%I', t.table_name), false, true, '')))[1]::text as ligne
    from information_schema.tables t
   where t.table_schema = 'public' and t.table_type = 'BASE TABLE'
  union all
  select 'auth.users=' || count(*) from auth.users
) comptes
order by ligne collate "C";
