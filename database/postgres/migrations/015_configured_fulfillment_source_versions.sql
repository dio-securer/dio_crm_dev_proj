-- Source-only migration. Apply exclusively during the separately authorized database rollout.
BEGIN;
ALTER TABLE crm_delivery ADD COLUMN IF NOT EXISTS source_version bigint NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS source_hash char(64) NULL;
ALTER TABLE crm_sales ADD COLUMN IF NOT EXISTS source_version bigint NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS source_hash char(64) NULL;
ALTER TABLE crm_return_exchange ADD COLUMN IF NOT EXISTS source_version bigint NOT NULL DEFAULT 0, ADD COLUMN IF NOT EXISTS source_hash char(64) NULL;
COMMIT;
