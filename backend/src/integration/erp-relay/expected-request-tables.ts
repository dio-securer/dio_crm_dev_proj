// F13b-1: the request tables (CRM -> ERP) of the ERP relay DB as the interface item definition (2025-01) describes them,
// one line a table: `column type` with ` !` for NOT NULL. Made from the uploaded document (Index sheet left out); the
// structure check (erp-worker-main --check) compares the real tables with this. Data only.
export const REQUEST_TABLES: Record<string, { interface: string; columns: string }> = {
  BCV100_CRM: { interface: 'CRM_IFRS_01',
    columns: 'id bigint !, co_cd varchar(20) !, U_Key nvarchar(100) !, hosp_nm nvarchar(300) !, biz_no varchar(20) !, ceo_nm nvarchar(50) !, ' +
      'zip_cd varchar(20) !, addr1 nvarchar(400) !, addr2 nvarchar(400), addr_prt nvarchar(400) !, medical_care_no varchar(50) !, ' +
      'open_dt datetime !, doctor_no nvarchar(500), email nvarchar(100) !, sal_kd varchar(20) !, tel nvarchar(50) !, fax nvarchar(50), ' +
      'homepage nvarchar(100), cust_cd varchar(20), cust_nm nvarchar(300), trade_bc varchar(10), trade_bc_nm nvarchar(100), use_yn char(1), ' +
      'appr_bc varchar(10), mgt_yn char(1), stat_bc char(1), sfdc_id nvarchar(100) !, sfdc_data char(1) !, erp_data char(1) !, itrg_cdt datetime !, ' +
      'itrg_fdt datetime, emp_no varchar(20)' },
  SSF100_CRM: { interface: 'CRM_IFRS_02',
    columns: 'co_cd varchar(20) !, U_Key varchar(100) !, cont_cust_cd varchar(20) !, cont_appr_req_date datetime !, cont_date datetime !, ' +
      'cont_kind_bc varchar(20) !, cont_method_bc varchar(20) !, cont_goods_nm nvarchar(255) !, cont_made_amt decimal(18,6) !, ' +
      'cont_good_amt decimal(18,6) !, cont_cond_amt decimal(18,6) !, cust_cp varchar(20), cont_install_amt decimal(18,6), ' +
      'cont_install_rate decimal(8,3), cont_install_rate_dc decimal(8,3), cust_email varchar(100), pkg_bc varchar(10) !, cont_rmks nvarchar(2000), ' +
      'cury_bc varchar(10), cont_no varchar(20), new_yn char(1), re_yn char(1), stat_bc1 varchar(10), stat_bc2 varchar(10), ' +
      'so_dept_rmks nvarchar(2000), close_yn char(1), close_dt datetime, cont_install_rate_final decimal(8,3), sfdc_id nvarchar(100), ' +
      'sfdc_data char(1) !, erp_data char(1) !, itrg_cdt datetime !, itrg_fdt datetime' },
  BCV100_CRM_INS: { interface: 'CRM_IFRS_01_1',
    columns: 'id bigint !, U_Key nvarchar(100) !, hosp_nm nvarchar(300) !, zip_cd varchar(20) !, addr1 nvarchar(400) !, addr_prt nvarchar(400) !, ' +
      'open_dt datetime !, tel nvarchar(50) !, homepage nvarchar(100), sfdc_id nvarchar(100) !' },
  SDC120_CRM: { interface: 'CRM_IFRS_33',
    columns: 'co_cd varchar(20) !, U_Key varchar(100) !, U_key_SSF100 varchar(100) !, setl_bc varchar(10) !, setl_amt decimal(18,6) !, install_mon int !, ' +
      'setl_date datetime !, setl_seq int, cont_no varchar(20), sfdc_data char(1) !, erp_data char(1) !, itrg_cdt datetime !, itrg_fdt datetime' },
  SDC130_CRM: { interface: 'CRM_IFRS_03',
    columns: 'co_cd varchar(20) !, U_Key varchar(100) !, U_Key_SSF100 varchar(100) !, setl_bc varchar(10) !, install_mon int !, setl_line_seq int !, ' +
      'setl_amt decimal(18,6) !, setl_date datetime !, sf_due_date datetime, setl_seq int, cont_no varchar(20), col_no varchar(20), ' +
      'col_date datetime, col_amt decimal(18,6), io_no varchar(20), io_seq int, sfdc_del_flag char(1), sfdc_data char(1) !, erp_data char(1), ' +
      'itrg_cdt datetime, itrg_fdt datetime' },
  SDC710_IF: { interface: 'CRM_IFRS_09',
    columns: 'co_cd varchar(20) !, U_Key varchar(100) !, emp_no varchar(20) !, duty_date varchar(10) !, go_leave_div varchar(1) !, AR_Key varchar(100) !, ' +
      'dental_clinic_name nvarchar(255) !, duty_time varchar(4) !, in_time datetime !, out_time datetime !, reason_contents nvarchar(200) !, ' +
      'remarks nvarchar(200), approval_yn varchar(1), approval_date varchar(8), approval_time datetime, approval_emp_no varchar(20), ' +
      'duty_update_yn varchar(1), Reject_Reason nvarchar(200), sfdc_data char(1) !, erp_data char(1) !, itrg_stat char(1) !, itrg_cdt datetime !, ' +
      'itrg_fdt datetime' },
  SDB100_CRM: { interface: 'CRM_IFRS_12',
    columns: 'co_cd varchar(20) !, U_Key varchar(100) !, U_Seq int !, so_dt date !, cust_cd varchar(20) !, cont_no varchar(20) !, so_bc varchar(10) !, ' +
      'itm_cd varchar(20) !, model_cd nvarchar(40) !, so_qty decimal(18,6) !, napum_type varchar(10) !, n_cust_cd varchar(20), n_addr nvarchar(300), ' +
      'n_zip_cd varchar(20), n_phone_no nvarchar(50), n_cust_nm2 nvarchar(100), n_seq int, quick_yn char(1), rmks nvarchar(254), ' +
      'ent_bc varchar(10) !, cdt datetime !, emp_no varchar(20) !, stat_bc varchar(10), erp_so_no varchar(20), erp_so_sq int, sfdc_data char(1) !, ' +
      'erp_data char(1) !, itrg_cdt datetime !, itrg_fdt datetime' },
};
