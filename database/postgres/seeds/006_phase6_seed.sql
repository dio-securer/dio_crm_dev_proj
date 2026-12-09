BEGIN;
MERGE INTO crm_permission AS t
USING (VALUES
 ('ORDER.READ','주문 조회'),
 ('ORDER.WRITE','주문 작성'),
 ('ORDER.SUBMIT','ERP 주문 요청'),
 ('DELIVERY.READ','납품/출고 조회'),
 ('SALES.READ','매출 조회'),
 ('RETURN_EXCHANGE.READ','반품/교환 조회'),
 ('PRODUCT_ORDER.READ','주문가능 품목 조회')
) AS s(permission_code,permission_name)
ON t.permission_code=s.permission_code
WHEN NOT MATCHED THEN INSERT(permission_code,permission_name,is_active) VALUES(s.permission_code,s.permission_name,true);

MERGE INTO crm_common_code AS t
USING (VALUES
 ('ORDER_STATUS','DRAFT','주문작성',10),
 ('ORDER_STATUS','REQUESTING','ERP 요청중',20),
 ('ORDER_STATUS','ACCEPTED','ERP 접수',30),
 ('ORDER_STATUS','PROCESSING','처리중',40),
 ('ORDER_STATUS','COMPLETED','완료',50),
 ('ORDER_STATUS','FAILED','실패',90),
 ('DELIVERY_ADDRESS_TYPE','ACCOUNT','거래처주소',10),
 ('DELIVERY_ADDRESS_TYPE','DIRECT','직접입력',20),
 ('RETURN_EXCHANGE_TYPE','RETURN','반품',10),
 ('RETURN_EXCHANGE_TYPE','EXCHANGE','교환',20)
) AS s(group_code,code,code_name,sort_order)
ON t.company_id IS NULL AND t.group_code=s.group_code AND t.code=s.code
WHEN NOT MATCHED THEN INSERT(company_id,group_code,code,code_name,sort_order,is_active,deleted_yn)
VALUES(NULL,s.group_code,s.code,s.code_name,s.sort_order,true,false);
COMMIT;
