BEGIN;
-- F13: the head office is known by the ERP company code 01 (migration 022 renames an older 'DIO' row).
INSERT INTO crm_company(company_code, company_name)
  SELECT '01', 'DIO' WHERE NOT EXISTS (SELECT 1 FROM crm_company WHERE company_code IN ('01','DIO'));

MERGE INTO crm_role AS T
USING (VALUES
 ('SALES_REP','영업담당자','SELF'),
 ('BRANCH_MANAGER','지점장','BRANCH'),
 ('HQ_MANAGER','본부장','DIVISION'),
 ('SALES_ADMIN','영업관리','ALL'),
 ('CRM_ADMIN','CRM 관리자','ALL'),
 ('INTEGRATION_ADMIN','Integration 관리자','SYSTEM')
) AS S(role_code,role_name,data_scope)
ON T.role_code=S.role_code
WHEN NOT MATCHED THEN INSERT(role_code,role_name,data_scope) VALUES(S.role_code,S.role_name,S.data_scope);

MERGE INTO crm_permission AS T
USING (VALUES
 ('USER.READ','사용자 조회'),
 ('ORG.READ','조직 조회'),
 ('AUDIT.READ','감사로그 조회'),
 ('INTERFACE.READ','인터페이스로그 조회'),
 ('INTERFACE.RETRY','인터페이스 재처리'),
 ('COMMON_CODE.MANAGE','공통코드 관리'),
 ('ROLE.MANAGE','권한 관리')
) AS S(permission_code,permission_name)
ON T.permission_code=S.permission_code
WHEN NOT MATCHED THEN INSERT(permission_code,permission_name) VALUES(S.permission_code,S.permission_name);
COMMIT;
