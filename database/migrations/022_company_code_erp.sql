-- F13: companies are named in the settings (metadata/) by company code, and the code is the ERP company code
-- (head office 01, Türkiye 43, Portugal 49, ...). The head office row seeded as 'DIO' becomes '01'.
-- Run once on each database; running it again changes nothing. This migration is not applied automatically by the tests.
SET XACT_ABORT ON;
BEGIN TRAN;
IF EXISTS (SELECT 1 FROM dbo.crm_company WHERE company_code = 'DIO')
   AND NOT EXISTS (SELECT 1 FROM dbo.crm_company WHERE company_code = '01')
  UPDATE dbo.crm_company SET company_code = '01' WHERE company_code = 'DIO';
COMMIT;
SELECT company_id, company_code, company_name FROM dbo.crm_company ORDER BY company_id;
