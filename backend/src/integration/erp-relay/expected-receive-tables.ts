// F13b-1: the receive tables (ERP -> CRM) of the ERP relay DB as the interface item definition (2025-01) describes them,
// one line a table: `column type` with ` !` for NOT NULL. Made from the uploaded document (Index sheet left out); the
// structure check (erp-worker-main --check) compares the real tables with this. Data only.
// One typo of the document is corrected: SDD100_CRM.cont_no "vartchar(20)" is varchar(20).
export const RECEIVE_TABLES: Record<string, { interface: string; columns: string }> = {
  SDC450_CRM: { interface: 'CRM_IFSO_04',
    columns: 'co_cd varchar(10) !, h_cont_no varchar(20) !, h_cont_cust_cd varchar(20) !, h_cont_cust_nm nvarchar(200) !, h_prime_no varchar(20) !, ' +
      'h_prime_dt datetime !, h_prime_amt decimal(18,6) !, h_include_amt decimal(18,6) !, d_equip_seq int !, d_equip_bc varchar(10) !, ' +
      'd_equip_bc_nm nvarchar(254) !, d_rental_period varchar(10) !, d_rental_period_nm nvarchar(254) !, d_year_fee decimal(18,5) !, ' +
      'd_rmks nvarchar(500), d_own_trans_yn char(1), rental_end_dt date, rental_end_chk char(1), equip_setup_dt datetime, remain_day decimal(5,0), ' +
      'intg_com char(1), itrg_cdt datetime, itrg_fdt datetime' },
  SDE100_CRM: { interface: 'CRM_IFSO_05',
    columns: 'co_cd varchar(10), nat_cd varchar(10), cust_cd varchar(20), cust_nm nvarchar(300), col_dt datetime, cont_no varchar(20), col_bc varchar(10), ' +
      'pay_bc varchar(10), tot_famt decimal(18,6), cury_bc varchar(10), ex_rt decimal(15,6), tot_amt decimal(18,6), col_no nvarchar(20), ' +
      'rmks nvarchar(200), intg_com char(1), itrg_cdt datetime, itrg_fdt datetime' },
  SDD100_CRM: { interface: 'CRM_IFSO_06',
    columns: 'co_cd varchar(10), nat_cd varchar(10), cust_cd varchar(20), cust_nm nvarchar(300), sal_dt datetime, cont_no varchar(20), ' +
      'sal_famt decimal(18,5), cury_bc varchar(10), ex_rt decimal(15,6), sal_amt decimal(18,5), vat_amt decimal(18,5), tot_amt decimal(18,5), ' +
      'sal_no varchar(20), rmks nvarchar(500), intg_com char(1), itrg_cdt datetime, itrg_fdt datetime' },
  SDC100_SUM_CRM: { interface: 'CRM_IFSO_07',
    columns: 'co_cd varchar(10), nat_cd varchar(10), cust_cd varchar(20), cust_nm nvarchar(300), chk char(1), close_yn varchar(10), ' +
      'cont_kind_bc varchar(10), cont_no varchar(20), cont_made_amt decimal(18,6), cont_good_amt decimal(18,6), cont_cond_amt decimal(18,6), ' +
      'cont_install_amt decimal(18,6), cont_install_rate decimal(8,3), cont_install_rate_dc decimal(8,3), mov_amt decimal(18,6), ' +
      'bal_amt decimal(18,6), to_cont_no varchar(20), to_amt decimal(18,6), fr_cont_no varchar(20), fr_amt decimal(18,6), intg_com char(1), ' +
      'itrg_cdt datetime, itrg_fdt datetime' },
  SDC100_DTL_CRM: { interface: 'CRM_IFSO_08',
    columns: 'co_cd varchar(10), nat_cd varchar(10), cont_cust_cd varchar(20), cont_cust_nm nvarchar(300), nat_nm nvarchar(300), cont_no varchar(20), ' +
      'data_div varchar(10), sal_type varchar(20), sal_type_nm nvarchar(254), cont_yyyymmdd varchar(10), rmks nvarchar(254), itm_nm nvarchar(300), ' +
      'qty decimal(18,6), up decimal(18,6), amt decimal(18,6), mov_amt1 decimal(18,6), sal_amt decimal(18,6), col_amt decimal(18,6), ' +
      'bal_amt decimal(18,6), rmk nvarchar(254), so_no varchar(20), fr_so_no varchar(20), sal_no varchar(20), tax_no varchar(20), accept_dt date, ' +
      'accept_nm nvarchar(50), insu_cd varchar(20)' },
  DMA100_CRM: { interface: 'CRM_IFSO_10',
    columns: 'pkg_bc varchar(10), nat_cd varchar(10), itm_cd varchar(20), model_cd varchar(40), itm_nm nvarchar(200), spec_size nvarchar(40), ' +
      'itm_bc varchar(10), grp1_cd nvarchar(20), grp1_nm nvarchar(100), grp2_cd nvarchar(20), grp2_nm nvarchar(100), grp3_cd nvarchar(20), ' +
      'grp3_nm nvarchar(100), so_grp1_cd nvarchar(20), so_grp1_nm nvarchar(100), so_grp2_cd nvarchar(20), so_grp2_nm nvarchar(100), end_yn char(1), ' +
      'order_yn char(1), lic_model_cd nvarchar(40), lic_no nvarchar(200), st_qty decimal(18,6), intg_com char(1), itrg_cdt datetime, ' +
      'itrg_fdt datetime' },
  PRICE_IF: { interface: 'CRM_IFSO_11',
    columns: 'pkg_bc varchar(10), nat_cd varchar(10), itm_cd varchar(20), model_cd varchar(40), itm_nm nvarchar(200), spec_size nvarchar(40), ' +
      'itm_bc varchar(10), itm_bc_nm nvarchar(254), grp1_cd nvarchar(20), grp1_nm nvarchar(50), grp2_cd nvarchar(20), grp2_nm nvarchar(50), ' +
      'grp3_cd nvarchar(20), grp3_nm nvarchar(50), so_grp1_cd nvarchar(20), so_grp1_nm nvarchar(50), so_grp2_cd nvarchar(20), ' +
      'so_grp2_nm nvarchar(50), end_yn char(1), order_yn char(1), lic_model_cd nvarchar(40), lic_no nvarchar(200), st_qty decimal(18,6), ' +
      'std_fup decimal(18,6), sale_up decimal(18,6)' },
  SDB150_CRM: { interface: 'CRM_IFSO_13',
    columns: 'co_cd varchar(20) !, so_no varchar(20) !, so_sq int !, cust_cd varchar(20), cont_no varchar(20), so_dt date, itm_cd varchar(20), ' +
      'itm_nm nvarchar(200), spec nvarchar(100), model_cd varchar(40), so_qty decimal(18,6), mov_qty decimal(18,6), rem_qty decimal(18,6), ' +
      'so_up decimal(18,6), so_amt decimal(18,6), rem_amt decimal(18,6), mov_no varchar(20) !, dlv_no nvarchar(100) !, ship_plan_dt date, ' +
      'rmks nvarchar(500), ent_bc varchar(10), ent_bc_nm nvarchar(100), intg_com char(1), itrg_cdt datetime, itrg_fdt datetime' },
  LEM300_CRM: { interface: 'CRM_IFSO_14',
    columns: 'co_cd varchar(20) !, out_dt date, cont_no varchar(20), itm_cd varchar(20), model_cd varchar(40), itm_nm nvarchar(200), spec nvarchar(100), ' +
      'mov_qty decimal(18,6), up decimal(18,6), mov_amt decimal(18,6), mov_no varchar(20) !, mov_sq int !, cury_bc varchar(10), ex_rt decimal(15,6), ' +
      'cust_cd varchar(20), rtn_bc varchar(10), rtn_bc_nm nvarchar(100), rtn_pay_bc varchar(10), rtn_pay_bc_nm nvarchar(100), rtn_open_yn char(1), ' +
      'intg_com char(1), itrg_cdt datetime, itrg_fdt datetime' },
  LEB120_CRM: { interface: 'CRM_IFSO_15',
    columns: 'co_cd varchar(20), seq int, out_dt date, model_cd varchar(40), itm_nm nvarchar(200), qty decimal(18,6), up decimal(18,6), amt decimal(18,6), ' +
      'cont_cond_amt decimal(18,6), cont_install_amt decimal(18,6), cont_install_rate_dc decimal(18,6), free_bc varchar(10), ' +
      'free_bc_nm nvarchar(254), cont_no varchar(20), so_no varchar(20), mov_no varchar(20), mov_sq int, so_bc varchar(10), so_bc_nm nvarchar(254), ' +
      'rmks nvarchar(254), insu_cd varchar(40), cury_bc varchar(10), cury_bc_nm nvarchar(254), ex_rt decimal(15,6)' },
  SDC991_IF: { interface: 'CRM_IFSO_17',
    columns: 'co_cd varchar(20), cont_kind_bc varchar(20), cont_kind_bc_nm nvarchar(254), cont_method_bc varchar(20), cont_method_bc_nm nvarchar(254)' },
  BCV300_IF: { interface: 'CRM_IFSO_18',
    columns: 'co_cd varchar(20), cust_cd varchar(20), seq int, fr_dt date, to_dt date, n_cust_cd varchar(20), n_cust_nm nvarchar(100), tel nvarchar(50), ' +
      'fax nvarchar(50), zip_cd varchar(20), addr nvarchar(300), rmks nvarchar(300), use_yn varchar(10), delivery_yn varchar(1), ' +
      'dept_cd varchar(20), intg_com char(1), itrg_cdt datetime, itrg_fdt datetime' },
  DMG900_CRM: { interface: 'CRM_IFSO_22',
    columns: 'co_cd varchar(20), parent_itm nvarchar(20), child_itm nvarchar(20), parent_itm_nm nvarchar(100), child_itm_nm nvarchar(100), ' +
      'rmks nvarchar(50), intg_com char(1), itrg_cdt datetime, itrg_fdt datetime' },
  SDC900_IF: { interface: 'CRM_IFSO_16',
    columns: 'co_cd varchar(20), cont_no varchar(20), to_amt decimal(18,5), to_cont_no varchar(20), dc_to_amt decimal(18,5), fr_amt decimal(18,5), ' +
      'fr_cont_no varchar(20), close_yn char(1), close_dt datetime, close_emp_no varchar(20), status varchar(10)' },
  BCA200V_IF: { interface: 'CRM_IFSO_19',
    columns: 'co_cd varchar(20), base_cd varchar(10), main_cd varchar(5), sub_cd varchar(5), title nvarchar(254), use_yn char(1), ord_sq int' },
  HRA100_IF: { interface: 'CRM_IFSO_20',
    columns: 'co_cd varchar(20), emp_no varchar(20), emp_nm1 nvarchar(50), emp_nm2 nvarchar(50), emp_nm3 nvarchar(50), dept_cd varchar(20), ' +
      'dept_nm nvarchar(50), work_dept varchar(20), work_dept_nm nvarchar(50), hire_dt date, retr_dt date, stat_bc varchar(10), email nvarchar(50), ' +
      'mobile nvarchar(50)' },
  DMG150_CRM: { interface: 'CRM_IFSO_21',
    columns: 'co_cd varchar(20), sub_cd varchar(20), sub_nm nvarchar(100), sub2_nm nvarchar(50), sub3_nm nvarchar(50), sub4_nm nvarchar(50), ' +
      'sub5_nm nvarchar(50), sub6_nm nvarchar(50), grp_cd nvarchar(20), grp_nm nvarchar(100), intg_com char(1), itrg_cdt datetime, ' +
      'itrg_fdt datetime' },
};
