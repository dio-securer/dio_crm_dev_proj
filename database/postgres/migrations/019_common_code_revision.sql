-- Source only. Apply only in an explicitly approved database migration window.
BEGIN;
ALTER TABLE crm_common_code ADD COLUMN IF NOT EXISTS public_id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE crm_common_code ADD COLUMN IF NOT EXISTS row_version bigint NOT NULL DEFAULT 1;
CREATE UNIQUE INDEX IF NOT EXISTS UX_common_code_public ON crm_common_code(public_id);
COMMIT;
