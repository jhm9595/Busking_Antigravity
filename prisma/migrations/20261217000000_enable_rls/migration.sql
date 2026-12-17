-- Enable row level security on every table of the schema this migration runs in.
-- The app connects as the tables' owner (e.g. busking_app), which is not subject
-- to RLS, so behaviour is unchanged; any other role (Supabase anon/authenticated,
-- Data API) gets no rows even if it were ever granted access.
-- New tables added by later migrations must enable RLS themselves.
DO $$
DECLARE t record;
BEGIN
  FOR t IN SELECT tablename FROM pg_tables WHERE schemaname = current_schema() LOOP
    EXECUTE format('ALTER TABLE %I.%I ENABLE ROW LEVEL SECURITY', current_schema(), t.tablename);
  END LOOP;
END $$;
