ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS encrypted_provider_no varchar(100) NULL;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS zip_code varchar(20) NULL;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS address_line1 varchar(400) NULL;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS address_line2 varchar(400) NULL;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS hospital_address varchar(400) NULL;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS open_date date NULL;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS doctor_license_no varchar(500) NULL;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS account_type varchar(20) NULL;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS fax varchar(50) NULL;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS homepage varchar(100) NULL;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS erp_trade_code varchar(10) NULL;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS erp_approval_code varchar(10) NULL;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS use_yn char(1) NOT NULL DEFAULT('1');
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS churn_risk_yn boolean NOT NULL DEFAULT false;
ALTER TABLE crm_account ADD COLUMN IF NOT EXISTS account_stat_code char(1) NULL;

INSERT INTO crm_common_code(company_id,group_code,code,code_name,sort_order,is_active,deleted_yn)
  SELECT NULL,'ACCOUNT_STATUS','NEW','신규',5,true,false WHERE NOT EXISTS (SELECT 1 FROM crm_common_code WHERE group_code='ACCOUNT_STATUS' AND code='NEW' AND company_id IS NULL);
INSERT INTO crm_common_code(company_id,group_code,code,code_name,sort_order,is_active,deleted_yn)
  SELECT NULL,'ACCOUNT_STATUS','NON_TRADING_OPP','비거래처_기회',25,true,false WHERE NOT EXISTS (SELECT 1 FROM crm_common_code WHERE group_code='ACCOUNT_STATUS' AND code='NON_TRADING_OPP' AND company_id IS NULL);
INSERT INTO crm_common_code(company_id,group_code,code,code_name,sort_order,is_active,deleted_yn)
  SELECT NULL,'ACCOUNT_STATUS','CLOSED','폐업',45,true,false WHERE NOT EXISTS (SELECT 1 FROM crm_common_code WHERE group_code='ACCOUNT_STATUS' AND code='CLOSED' AND company_id IS NULL);
INSERT INTO crm_common_code(company_id,group_code,code,code_name,sort_order,is_active,deleted_yn)
  SELECT NULL,'ACCOUNT_TYPE','BC505600','의원',10,true,false WHERE NOT EXISTS (SELECT 1 FROM crm_common_code WHERE group_code='ACCOUNT_TYPE' AND code='BC505600' AND company_id IS NULL);
INSERT INTO crm_common_code(company_id,group_code,code,code_name,sort_order,is_active,deleted_yn)
  SELECT NULL,'ACCOUNT_TYPE','BC505800','병원',20,true,false WHERE NOT EXISTS (SELECT 1 FROM crm_common_code WHERE group_code='ACCOUNT_TYPE' AND code='BC505800' AND company_id IS NULL);
