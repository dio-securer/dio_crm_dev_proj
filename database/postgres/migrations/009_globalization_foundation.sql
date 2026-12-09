-- CRM-GL-001 Globalization Foundation
-- SOURCE BASELINE ONLY. Review company values before DEV/UAT apply.
BEGIN;
ALTER TABLE crm_company ADD COLUMN IF NOT EXISTS country_code char(2) NULL;
ALTER TABLE crm_company ADD COLUMN IF NOT EXISTS default_locale varchar(20) NULL;
ALTER TABLE crm_company ADD COLUMN IF NOT EXISTS default_currency char(3) NULL;
ALTER TABLE crm_company ADD COLUMN IF NOT EXISTS default_timezone varchar(80) NULL;
ALTER TABLE crm_company ADD COLUMN IF NOT EXISTS market_profile_code varchar(50) NULL;
ALTER TABLE crm_company ADD COLUMN IF NOT EXISTS workflow_profile_code varchar(50) NULL;
ALTER TABLE crm_company ADD COLUMN IF NOT EXISTS map_profile_code varchar(50) NULL;

ALTER TABLE crm_user ADD COLUMN IF NOT EXISTS preferred_locale varchar(20) NULL;
ALTER TABLE crm_user ADD COLUMN IF NOT EXISTS timezone_override varchar(80) NULL;

-- Existing source baseline is KR. Confirm company-by-company before environment apply.
UPDATE crm_company SET
  country_code = COALESCE(country_code, 'KR'),
  default_locale = COALESCE(default_locale, 'ko-KR'),
  default_currency = COALESCE(default_currency, 'KRW'),
  default_timezone = COALESCE(default_timezone, 'Asia/Seoul'),
  market_profile_code = COALESCE(market_profile_code, 'KR_SALES'),
  workflow_profile_code = COALESCE(workflow_profile_code, 'KR_SALES_APPROVAL'),
  map_profile_code = COALESCE(map_profile_code, 'KR_DEFAULT');

ALTER TABLE crm_company DROP CONSTRAINT IF EXISTS CK_crm_company_country_code;
ALTER TABLE crm_company ADD CONSTRAINT CK_crm_company_country_code CHECK (country_code IS NULL OR country_code ~ '^[A-Z][A-Z]$');

CREATE INDEX IF NOT EXISTS IX_crm_company_market_profile ON crm_company(market_profile_code, country_code);
COMMIT;
