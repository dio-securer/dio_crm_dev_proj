-- Source only: apply to an isolated database before accepting configured collection ingestion.
BEGIN;
ALTER TABLE crm_collection_actual ADD COLUMN IF NOT EXISTS source_version bigint NOT NULL
    DEFAULT 0;
COMMIT;
