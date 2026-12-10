// F13b: the differences between the documents (2025-01) and the real relay DB that were seen on 158 (dio_crm_test,
// 2026-12-10 structure check) and accepted: the real DB wins. The structure check reports only what is not listed here,
// so a table changed after this check is still caught. Names only; no address or row content.
export const KNOWN_MISSING_TABLES = ['BCA200V_IF', 'BCV100_CRM_INS', 'BCV300_IF', 'HRA100_IF', 'PRICE_IF', 'SDC710_IF', 'SDC900_IF', 'SDC991_IF'];
export const KNOWN_MISSING_COLUMNS = ['DMA100_CRM.lic_model_cd', 'DMA100_CRM.lic_no', 'DMA100_CRM.nat_cd', 'SSF100_CRM.stat_bc1', 'SSF100_CRM.stat_bc2'];
export const KNOWN_EXTRA_COLUMNS = ['BCV100_CRM.intg_com', 'BCV100_CRM.itrg_stat', 'DMA100_CRM.co_cd', 'LEB120_CRM.cont_install_amt_dc', 'SDB150_CRM.dlv_bc',
  'SDB150_CRM.dlv_nm', 'SDB150_CRM.dlv_url', 'SDB150_CRM.shipPlanDt', 'SDC100_DTL_CRM.seq', 'SSF100_CRM.start_bc1', 'SSF100_CRM.start_bc2'];
/** column: the real type. */
export const KNOWN_TYPES: Record<string, string> = {
  'BCV100_CRM.stat_bc': 'varchar(10)', 'DMG150_CRM.grp_cd': 'varchar(20)', 'LEB120_CRM.co_cd': 'varchar(10)', 'LEB120_CRM.seq': 'bigint',
  'SDB100_CRM.model_cd': 'varchar(40)', 'SDB100_CRM.U_Seq': 'varchar(20)', 'SDB150_CRM.rmks': 'nvarchar(1000)', 'SDC100_DTL_CRM.accept_nm': 'datetime2',
  'SDC450_CRM.equip_setup_dt': 'date', 'SDE100_CRM.ex_rt': 'decimal(18,6)', 'SSF100_CRM.U_Key': 'nvarchar(100)',
};
/** Columns whose NULL rule is the opposite of the documents' (the real rule wins). */
export const KNOWN_NULL_FLIPS = [
  'BCV100_CRM.erp_data', 'BCV100_CRM.itrg_cdt', 'BCV100_CRM.open_dt', 'BCV100_CRM.sfdc_data', 'BCV100_CRM.sfdc_id', 'BCV100_CRM.U_Key', 'DMA100_CRM.itm_cd',
  'DMG150_CRM.co_cd', 'DMG150_CRM.sub_cd', 'DMG900_CRM.child_itm', 'DMG900_CRM.co_cd', 'DMG900_CRM.parent_itm', 'LEB120_CRM.cont_no', 'LEB120_CRM.cury_bc',
  'LEB120_CRM.free_bc', 'LEB120_CRM.insu_cd', 'LEB120_CRM.itm_nm', 'LEB120_CRM.model_cd', 'LEB120_CRM.mov_no', 'LEB120_CRM.mov_sq', 'LEB120_CRM.out_dt',
  'LEB120_CRM.so_bc', 'LEB120_CRM.so_no', 'SDB100_CRM.erp_data', 'SDB100_CRM.itrg_cdt', 'SDB100_CRM.sfdc_data', 'SDB100_CRM.so_qty',
  'SDC100_DTL_CRM.co_cd', 'SDC100_DTL_CRM.cont_cust_cd', 'SDC100_DTL_CRM.cont_cust_nm', 'SDC100_DTL_CRM.cont_no', 'SDC100_DTL_CRM.cont_yyyymmdd',
  'SDC100_DTL_CRM.data_div', 'SDC100_DTL_CRM.itm_nm', 'SDC100_DTL_CRM.nat_cd', 'SDC100_DTL_CRM.sal_type', 'SDC100_SUM_CRM.chk', 'SDC100_SUM_CRM.close_yn',
  'SDC100_SUM_CRM.co_cd', 'SDC100_SUM_CRM.cont_kind_bc', 'SDC100_SUM_CRM.cont_no', 'SDC100_SUM_CRM.cust_cd', 'SDC100_SUM_CRM.cust_nm',
  'SDC100_SUM_CRM.fr_cont_no', 'SDC100_SUM_CRM.nat_cd', 'SDC100_SUM_CRM.to_cont_no', 'SDC450_CRM.d_year_fee', 'SDC450_CRM.h_include_amt',
  'SDC450_CRM.h_prime_amt', 'SDD100_CRM.co_cd', 'SDD100_CRM.cont_no', 'SDD100_CRM.cury_bc', 'SDD100_CRM.cust_cd', 'SDD100_CRM.cust_nm', 'SDD100_CRM.nat_cd',
  'SDD100_CRM.sal_dt', 'SDD100_CRM.sal_no', 'SDE100_CRM.co_cd', 'SDE100_CRM.col_no', 'SDE100_CRM.cont_no',
];
