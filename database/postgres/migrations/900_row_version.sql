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

-- The screens of the configuration layer send and receive the version as text: 0x and 16 hex digits, the form the
-- SQL Server row version had. These two functions keep that form, so the screens and their checks stay as they are.
CREATE OR REPLACE FUNCTION crm_version_text(v bigint) RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
  SELECT '0x' || lpad(upper(to_hex(v)), 16, '0')
$fn$;
CREATE OR REPLACE FUNCTION crm_version_value(t text) RETURNS bigint LANGUAGE sql IMMUTABLE AS $fn$
  SELECT ('x' || lpad(substr(t, 3), 16, '0'))::bit(64)::bigint
$fn$;
