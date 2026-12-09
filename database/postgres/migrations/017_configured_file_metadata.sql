-- Source only. Legacy rows remain unassigned until a separately reviewed ownership migration.
BEGIN;
ALTER TABLE crm_file_metadata ADD COLUMN IF NOT EXISTS company_id bigint NULL REFERENCES crm_company(company_id), ADD COLUMN IF NOT EXISTS upload_receipt_id uuid NULL, ADD COLUMN IF NOT EXISTS content_sha256 char(64) NULL;
CREATE UNIQUE INDEX IF NOT EXISTS UX_file_upload_receipt ON crm_file_metadata(company_id,upload_receipt_id) WHERE company_id IS NOT NULL AND upload_receipt_id IS NOT NULL;
INSERT INTO crm_permission(permission_code,permission_name,is_active)
  SELECT 'FILE.WRITE','첨부 파일 등록',true WHERE NOT EXISTS (SELECT 1 FROM crm_permission WHERE permission_code='FILE.WRITE');
COMMIT;
