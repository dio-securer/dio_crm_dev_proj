-- Source only. No automatic migration or connection.
BEGIN;
ALTER TABLE crm_lead ADD COLUMN IF NOT EXISTS hira_source_version bigint NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS hira_source_hash char(64) NULL;
COMMIT;
