-- Rôles que la sauvegarde de Supabase référence (politiques, droits). À créer AVANT de restaurer dans un
-- Postgres vierge ; sur un projet Supabase neuf ils existent déjà.
do $$
declare r text;
begin
  foreach r in array array['anon', 'authenticated', 'service_role', 'authenticator',
                           'supabase_auth_admin', 'supabase_admin', 'dashboard_user'] loop
    if not exists (select 1 from pg_roles where rolname = r) then
      execute format('create role %I nologin', r);
    end if;
  end loop;
end $$;
