-- F13a: SQL Server changed the row version column by itself on every update. PostgreSQL has no such type, so
-- row_version is a bigint that this trigger raises by one on every update. The services compare it to
-- tell that somebody else saved the row first. Run after the other scripts; running it again changes nothing.
CREATE OR REPLACE FUNCTION crm_bump_row_version() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  NEW.row_version := OLD.row_version + 1;
  RETURN NEW;
END
$fn$;

DO $do$
DECLARE t text;
BEGIN
  FOR t IN SELECT table_name FROM information_schema.columns
            WHERE table_schema = current_schema() AND column_name = 'row_version' ORDER BY table_name
  LOOP
    EXECUTE format('CREATE OR REPLACE TRIGGER trg_row_version BEFORE UPDATE ON %I FOR EACH ROW EXECUTE FUNCTION crm_bump_row_version()', t);
  END LOOP;
END
$do$;
