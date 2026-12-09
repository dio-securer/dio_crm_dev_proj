-- Source migration only. Apply after isolated-DB review; not executed by local checks.
BEGIN;
DO $do$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = current_schema()
                  AND table_name = 'crm_activity_report' AND column_name = 'approval_round') THEN
    ALTER TABLE crm_activity_report ADD COLUMN approval_round integer NOT NULL DEFAULT 0;
    UPDATE crm_activity_report SET approval_round = 1 WHERE status <> 'DRAFT';
  END IF;
END
$do$;
ALTER TABLE crm_activity_report ADD COLUMN IF NOT EXISTS branch_comment varchar(1000) NULL;
ALTER TABLE crm_activity_report ADD COLUMN IF NOT EXISTS division_comment varchar(1000) NULL;
ALTER TABLE crm_activity_report ADD COLUMN IF NOT EXISTS row_version bigint NOT NULL DEFAULT 1;
COMMIT;
