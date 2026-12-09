BEGIN;
MERGE INTO crm_permission AS t
USING (VALUES
 ('ERP_ACCOUNT.REQUEST','ERP 거래처 등록 요청'),
 ('CONTRACT.READ','계약 조회'),
 ('CONTRACT.WRITE','계약 생성/수정'),
 ('CONTRACT.ERP_REQUEST','ERP 계약 등록 요청'),
 ('COLLECTION.READ','실수금/수금계획 조회'),
 ('COLLECTION.PLAN.WRITE','수금계획 작성/변경'),
 ('INTEGRATION.RESULT.WRITE','ERP 연동 결과 반영')
) AS s(permission_code,permission_name)
ON t.permission_code=s.permission_code
WHEN NOT MATCHED THEN INSERT(permission_code,permission_name,is_active) VALUES(s.permission_code,s.permission_name,true);

MERGE INTO crm_common_code AS t
USING (VALUES
 ('CONTRACT_STATUS','DRAFT','계약작성',10),
 ('CONTRACT_STATUS','ERP_REQUESTED','ERP 등록요청',20),
 ('CONTRACT_STATUS','ERP_APPROVED','ERP 승인완료',30),
 ('CONTRACT_STATUS','ERP_FAILED','ERP 연동실패',40),
 ('CONTRACT_STATUS','CLOSED','마감',90),
 ('COLLECTION_ADJUSTMENT','ORIGINAL','최초계획',10),
 ('COLLECTION_ADJUSTMENT','SPLIT','분할',20),
 ('COLLECTION_ADJUSTMENT','ARREARS_REALLOCATION','미수재할당',30)
) AS s(group_code,code,code_name,sort_order)
ON t.company_id IS NULL AND t.group_code=s.group_code AND t.code=s.code
WHEN NOT MATCHED THEN INSERT(company_id,group_code,code,code_name,sort_order,is_active,deleted_yn)
VALUES(NULL,s.group_code,s.code,s.code_name,s.sort_order,true,false);
COMMIT;
