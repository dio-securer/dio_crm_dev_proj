-- Source only; no automatic connection or execution.
BEGIN;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS hospital_size int NULL;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS main_system varchar(4000) NULL;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS sub_system varchar(4000) NULL;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS dio_product_usage varchar(4000) NULL;
COMMIT;
