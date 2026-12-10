// F16-6: fills the product records of the companies that take the ERP item master (features.json, erp_integration) from
// the CRM copy of DMA100_CRM (crm_erp_row). Runs after the worker has read the relay table: only the copies that changed
// (or went missing) since the last fill are read, in batches; each batch is one transaction in which the published version
// must still be the one read, products are found by item code, new ones made and changed fields written through the
// record store (change rows, formulas), and the fill position kept. Products are never deleted (decideFill, engine).
import { PRODUCT_ERP_TABLE, PRODUCT_FILL_FEATURE, PRODUCT_OBJECT, decideFill } from '@dio-crm/engine';
import type { ErpItem, RuntimeModel } from '@dio-crm/engine';
import { featureOnFor } from '@dio-crm/contracts/metadata';
import { PublishedCheck, assertStillPublished } from './crm-meta-published';
import type { MetaQuery, MetaTransactional } from './crm-meta-version-store';
import type { ObjectShape } from './crm-obj-names';
import { listStatement } from './crm-obj-sql';
import { recordOf, recordTx } from './crm-obj-store';

export interface FillPublished { model: RuntimeModel; shape(objectKey: string): Promise<ObjectShape>; check?: PublishedCheck }
export interface FillCount { companyId: number; read: number; created: number; updated: number; position: string | null }
export interface KeyedItem { key: string; item: ErpItem }

const STATE_DDL = `CREATE TABLE IF NOT EXISTS "crm_erp_fill_state" ("fill_key" VARCHAR(64) NOT NULL, "company_id" BIGINT NOT NULL,
  "position" TIMESTAMPTZ NULL, "row_key" VARCHAR(400) NULL, "updated_at" TIMESTAMPTZ NOT NULL DEFAULT now(), CONSTRAINT "pk_crm_erp_fill_state" PRIMARY KEY ("fill_key", "company_id"))`;
const BATCH = 500;
export const ACTOR = 'erp-worker:product-fill';

/** The companies whose code the fill feature names (all active companies when the feature has no list). */
export async function fillCompanies(query: MetaQuery, model: RuntimeModel): Promise<number[]> {
  const rows = (await query('SELECT company_id, company_code FROM crm_company WHERE is_active = true ORDER BY company_id', {})).recordset;
  return rows.filter(r => featureOnFor(model.bundle.features, PRODUCT_FILL_FEATURE, r.company_code == null ? undefined : String(r.company_code))).map(r => Number(r.company_id));
}

/** Writes the items into the products of one company, in one transaction. */
export async function applyItems(query: MetaQuery, current: FillPublished, shape: ObjectShape, companyId: number, items: KeyedItem[], at: Date): Promise<{ created: number; updated: number }> {
  if (current.check) await assertStillPublished(query, current.check, 'shared');
  const scope = { companyId, actor: ACTOR };
  const codes = [...new Set(items.map(i => (i.item.data.itm_cd ?? '').trim()).filter(Boolean))];
  const found = codes.length
    ? (await query(...asArgs(listStatement(shape, scope, { kind: 'all' }, { limit: codes.length * 2, offset: 0 }, { filter: { op: 'in', field: 'item_code', value: codes } })))).recordset.map(r => recordOf(shape, r))
    : [];
  const byCode = new Map(found.map(r => [String(r.values.item_code), r]));
  const tx = recordTx(query, at);
  let created = 0, updated = 0;
  for (const { item } of items) {
    const code = (item.data.itm_cd ?? '').trim(), existing = byCode.get(code);
    const d = decideFill(item, existing?.values);
    if (d.kind === 'create') { byCode.set(code, await tx.insert(shape, scope, d.values)); created++; }
    else if (d.kind === 'update') { byCode.set(code, await tx.update(shape, scope, existing!, d.values)); updated++; }
  }
  return { created, updated };
}
const asArgs = (s: { text: string; params: Record<string, unknown> }) => [s.text, s.params] as const;

/** The copies of DMA100_CRM changed or gone after the position, oldest first (ties by key). */
async function changedItems(query: MetaQuery, position: string | null, key: string | null, limit: number): Promise<(KeyedItem & { at: string })[]> {
  const rows = (await query(`SELECT "row_key", "data", "flag", "gone_at", to_char(GREATEST("changed_at", COALESCE("gone_at", "changed_at")) AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS "at"
    FROM "crm_erp_row" WHERE "interface_key" = @iface
      AND (CAST(@position AS timestamptz) IS NULL OR GREATEST("changed_at", COALESCE("gone_at", "changed_at")) > CAST(@position AS timestamptz)
        OR (GREATEST("changed_at", COALESCE("gone_at", "changed_at")) = CAST(@position AS timestamptz) AND "row_key" > @key))
    ORDER BY GREATEST("changed_at", COALESCE("gone_at", "changed_at")), "row_key" LIMIT ${Math.trunc(limit)}`, { iface: PRODUCT_ERP_TABLE, position, key: key ?? '' })).recordset;
  return rows.map(r => ({ key: String(r.row_key), at: String(r.at), item: { data: (typeof r.data === 'string' ? JSON.parse(r.data) : r.data) as ErpItem['data'], flag: r.flag == null ? null : String(r.flag), gone: r.gone_at != null } }));
}

/** One fill of every company the feature names; the copy table must exist (the worker made it). */
export async function fillProducts(db: MetaTransactional, published: () => Promise<FillPublished | undefined>, now: () => Date = () => new Date()): Promise<FillCount[]> {
  const current = await published();
  if (!current) throw new Error('PRODUCT_FILL_NOTHING_PUBLISHED');
  if (!current.model.object(PRODUCT_OBJECT)) throw new Error('PRODUCT_FILL_NO_PRODUCT_OBJECT');
  const shape = await current.shape(PRODUCT_OBJECT);
  const companies = await db.transaction(q => fillCompanies(q, current.model));
  const out: FillCount[] = [];
  for (const companyId of companies) {
    const count: FillCount = { companyId, read: 0, created: 0, updated: 0, position: null };
    for (;;) {
      const done = await db.transaction(async q => {
        await q(STATE_DDL, {});
        const [state] = (await q('SELECT to_char("position" AT TIME ZONE \'UTC\', \'YYYY-MM-DD"T"HH24:MI:SS.US"Z"\') AS "position", "row_key" FROM "crm_erp_fill_state" WHERE "fill_key" = @fill AND "company_id" = @companyId FOR UPDATE',
          { fill: PRODUCT_ERP_TABLE, companyId })).recordset;
        const items = await changedItems(q, state?.position == null ? null : String(state.position), state?.row_key == null ? null : String(state.row_key), BATCH);
        if (!items.length) return true;
        const r = await applyItems(q, current, shape, companyId, items, now());
        const last = items[items.length - 1];
        await q(`INSERT INTO "crm_erp_fill_state" ("fill_key", "company_id", "position", "row_key", "updated_at") VALUES (@fill, @companyId, CAST(@position AS timestamptz), @key, now())
          ON CONFLICT ("fill_key", "company_id") DO UPDATE SET "position" = EXCLUDED."position", "row_key" = EXCLUDED."row_key", "updated_at" = now()`,
          { fill: PRODUCT_ERP_TABLE, companyId, position: last.at, key: last.key });
        count.read += items.length; count.created += r.created; count.updated += r.updated; count.position = last.at;
        return items.length < BATCH;
      });
      if (done) break;
    }
    out.push(count);
  }
  return out;
}

