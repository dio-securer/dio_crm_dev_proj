BEGIN;
MERGE INTO crm_permission AS t
USING (VALUES
 ('OPPORTUNITY.READ','Opportunity 조회'),
 ('OPPORTUNITY.WRITE','Opportunity 생성/수정/보관'),
 ('OPPORTUNITY.STAGE','Opportunity 단계변경'),
 ('OPPORTUNITY.STAGE.REOPEN','Closed Opportunity 재오픈'),
 ('OPPORTUNITY.PRODUCT.WRITE','Opportunity 패키지/제품 편집'),
 ('PRODUCT_PACKAGE.READ','패키지/제품 조회'),
 ('PRODUCT_PACKAGE.MANAGE','패키지/제품 Master 관리'),
 ('PIPELINE.READ','Pipeline/Funnel 조회')
) AS s(permission_code,permission_name)
ON t.permission_code=s.permission_code
WHEN NOT MATCHED THEN INSERT(permission_code,permission_name,is_active) VALUES(s.permission_code,s.permission_name,true);

MERGE INTO crm_common_code AS t
USING (VALUES
 ('OPPORTUNITY_STAGE','NEEDS_ANALYSIS','니즈파악',10),
 ('OPPORTUNITY_STAGE','PROPOSAL','제안',20),
 ('OPPORTUNITY_STAGE','NEGOTIATION','협상',30),
 ('OPPORTUNITY_STAGE','CLOSED_WON','수주성공',90),
 ('OPPORTUNITY_STAGE','CLOSED_LOST','수주실패',99),
 ('OPPORTUNITY_TYPE','NEW','신규',10),
 ('OPPORTUNITY_TYPE','EXISTING','기존',20),
 ('OPPORTUNITY_TYPE','RECONTRACT','재계약',30),
 ('FORECAST_CATEGORY','PIPELINE','Pipeline',10),
 ('FORECAST_CATEGORY','BEST_CASE','Best Case',20),
 ('FORECAST_CATEGORY','COMMIT','Commit',30),
 ('FORECAST_CATEGORY','OMITTED','Omitted',99),
 ('PRODUCT_ITEM_TYPE','PACKAGE','패키지',10),
 ('PRODUCT_ITEM_TYPE','PRODUCT','제품',20)
) AS s(group_code,code,code_name,sort_order)
ON t.company_id IS NULL AND t.group_code=s.group_code AND t.code=s.code
WHEN NOT MATCHED THEN INSERT(company_id,group_code,code,code_name,sort_order,is_active,deleted_yn)
VALUES(NULL,s.group_code,s.code,s.code_name,s.sort_order,true,false);
COMMIT;
