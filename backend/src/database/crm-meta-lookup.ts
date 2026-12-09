// Lookup tables of the published menu and dictionary (F12, dio decision 2026-12-03 12:03Z "버전 표 + 조회용 표").
// The source stays the published version in crm_meta_version; these two tables only let a person read the menu and the
// dictionary line by line with SQL. They are filled again in the transaction that moves the published pointer (every
// publish and every rollback), so they always show exactly the published version and never a staged one.
// Only crm_meta_* tables (our own namespace), created when missing; nothing here touches another table.
import { bundleFromFiles } from '@dio-crm/contracts/metadata';
import type { MetaQuery } from './crm-meta-version-store';

type File = { path: string; content: string };

export const MENU_LOOKUP_DDL = `IF OBJECT_ID(N'dbo.crm_meta_menu', N'U') IS NULL
CREATE TABLE dbo.crm_meta_menu (
  menu_id NVARCHAR(60) NOT NULL CONSTRAINT pk_crm_meta_menu PRIMARY KEY,
  version_id INT NOT NULL,
  parent_id NVARCHAR(60) NULL,
  label_key NVARCHAR(100) NOT NULL,
  sort_order INT NOT NULL,
  icon NVARCHAR(40) NULL,
  object_key NVARCHAR(100) NULL,
  route NVARCHAR(100) NULL,
  mobile_slot INT NULL,
  company_codes NVARCHAR(4000) NULL,
  feature_key NVARCHAR(100) NULL,
  permission NVARCHAR(100) NULL,
  is_active BIT NOT NULL
)`;
export const TERM_LOOKUP_DDL = `IF OBJECT_ID(N'dbo.crm_meta_term', N'U') IS NULL
CREATE TABLE dbo.crm_meta_term (
  term_key NVARCHAR(100) NOT NULL,
  locale NVARCHAR(10) NOT NULL,
  version_id INT NOT NULL,
  term_text NVARCHAR(2000) NOT NULL,
  CONSTRAINT pk_crm_meta_term PRIMARY KEY (term_key, locale)
)`;
/** F13-1: a table made by F12 still has the column of company numbers; it now holds company codes. */
export const MENU_LOOKUP_RENAME = `IF COL_LENGTH(N'dbo.crm_meta_menu', N'company_ids') IS NOT NULL
EXEC sp_rename N'dbo.crm_meta_menu.company_ids', N'company_codes', N'COLUMN'`;
export const MENU_LOOKUP_CLEAR = 'DELETE FROM dbo.crm_meta_menu';
export const TERM_LOOKUP_CLEAR = 'DELETE FROM dbo.crm_meta_term';
/** One statement per table: the rows go as one JSON parameter (no SQL is built from values). */
export const MENU_LOOKUP_FILL = `INSERT INTO dbo.crm_meta_menu (menu_id, version_id, parent_id, label_key, sort_order, icon, object_key, route, mobile_slot, company_codes, feature_key, permission, is_active)
SELECT r.menu_id, @versionId, r.parent_id, r.label_key, r.sort_order, r.icon, r.object_key, r.route, r.mobile_slot, r.company_codes, r.feature_key, r.permission, r.is_active
FROM OPENJSON(@rows) WITH (menu_id NVARCHAR(60), parent_id NVARCHAR(60), label_key NVARCHAR(100), sort_order INT, icon NVARCHAR(40), object_key NVARCHAR(100),
  route NVARCHAR(100), mobile_slot INT, company_codes NVARCHAR(4000), feature_key NVARCHAR(100), permission NVARCHAR(100), is_active BIT) AS r`;
export const TERM_LOOKUP_FILL = `INSERT INTO dbo.crm_meta_term (term_key, locale, version_id, term_text)
SELECT r.term_key, r.locale, @versionId, r.term_text
FROM OPENJSON(@rows) WITH (term_key NVARCHAR(100), locale NVARCHAR(10), term_text NVARCHAR(2000)) AS r`;

export interface MenuLookupRow {
  menu_id: string; parent_id: string | null; label_key: string; sort_order: number; icon: string | null; object_key: string | null; route: string | null;
  mobile_slot: number | null; company_codes: string | null; feature_key: string | null; permission: string | null; is_active: boolean;
}
export interface TermLookupRow { term_key: string; locale: string; term_text: string }

/** The rows of a version's files: its menu nodes and its translations. Files that make no bundle give none. */
export function lookupRows(files: readonly File[]): { menu: MenuLookupRow[]; terms: TermLookupRow[] } {
  const bundle = files.length ? bundleFromFiles([...files]).bundle : undefined;
  const menu = (bundle?.menu?.nodes ?? []).map(n => ({
    menu_id: n.id, parent_id: n.parentId, label_key: n.labelKey, sort_order: n.order, icon: n.icon ?? null, object_key: n.object ?? null, route: n.route ?? null,
    mobile_slot: n.mobile ?? null, company_codes: n.companyCodes?.length ? n.companyCodes.join(',') : null, feature_key: n.featureKey ?? null, permission: n.permission ?? null, is_active: n.active,
  }));
  const terms = (bundle?.terms?.translations ?? []).map(t => ({ term_key: t.termKey, locale: t.locale, term_text: t.text }));
  return { menu, terms };
}

/** `id` and `files`: the version published from now on; undefined when nothing is published (the tables are emptied). */
export async function syncPublishedLookups(query: MetaQuery, id: number | undefined, files: readonly File[] | undefined): Promise<void> {
  await query(MENU_LOOKUP_DDL);
  await query(MENU_LOOKUP_RENAME);
  await query(TERM_LOOKUP_DDL);
  await query(MENU_LOOKUP_CLEAR);
  await query(TERM_LOOKUP_CLEAR);
  if (id === undefined || !files?.length) return;
  const { menu, terms } = lookupRows(files);
  if (menu.length) await query(MENU_LOOKUP_FILL, { versionId: id, rows: JSON.stringify(menu) });
  if (terms.length) await query(TERM_LOOKUP_FILL, { versionId: id, rows: JSON.stringify(terms) });
}
