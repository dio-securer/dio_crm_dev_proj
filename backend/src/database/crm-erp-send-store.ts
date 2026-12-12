// F13b-5: the CRM side of the send. crm_erp_send keeps one row a send of a record (its relay key U_Key): PREPARED while
// the rows are being written to 158, SENT once they are there, ANSWERED when the ERP's answer is written back, REFUSED
// when a required value was empty (nothing was written). The record itself shows the state to the user (integration
// status, error text). The rows written to 158 are never stored here; they are built again from the record.
import { SEND_OBJECTS, accountRows, contractRows, orderRows, refusedValues, sendKey } from '@dio-crm/engine';
import type { Answer, Built, RecordValue, RuntimeModel, SendBase, SendObjectDef, SendRow, SendSettings } from '@dio-crm/engine';
import { featureOnFor } from '@dio-crm/contracts/metadata';
import type { MetaQuery } from './crm-meta-version-store';
import { PublishedCheck, assertStillPublished } from './crm-meta-published';
import type { ObjectShape } from './crm-obj-names';
import { Condition } from './crm-obj-filter';
import { getStatement, listStatement } from './crm-obj-sql';
import { StoredRecord, recordOf, recordTx } from './crm-obj-store';

export const SEND_DDL = [
  `CREATE TABLE IF NOT EXISTS "crm_erp_send" ("u_key" VARCHAR(100) CONSTRAINT "pk_crm_erp_send" PRIMARY KEY, "company_id" BIGINT NOT NULL,
    "object_key" VARCHAR(40) NOT NULL, "record_id" BIGINT NOT NULL, "attempt" INT NOT NULL, "state" VARCHAR(20) NOT NULL, "error_code" VARCHAR(400) NULL,
    "prepared_at" TIMESTAMPTZ NOT NULL, "sent_at" TIMESTAMPTZ NULL, "answered_at" TIMESTAMPTZ NULL)`,
  `CREATE INDEX IF NOT EXISTS "ix_crm_erp_send_state" ON "crm_erp_send" ("object_key", "state", "company_id")`,
];
export const SEND_ACTOR = 'erp-worker:send';
/** The ERP feature (features.json): only its companies send. */
export const SEND_FEATURE = 'erp_integration';

export interface SendPublished { model: RuntimeModel; shape(objectKey: string): Promise<ObjectShape>; check?: PublishedCheck }
/** The objects the send reads, their tables resolved before any send transaction (resolving one opens its own). */
export const SEND_READS = ['account', 'contract', 'payment_schedule', 'order', 'order_item', 'product'] as const;
export interface SendModel { model: RuntimeModel; check?: PublishedCheck; shapes: Record<string, ObjectShape> }
export async function sendModel(cur: SendPublished): Promise<SendModel> {
  const shapes: Record<string, ObjectShape> = {};
  for (const key of SEND_READS) if (cur.model.object(key)) shapes[key] = await cur.shape(key);
  return { model: cur.model, check: cur.check, shapes };
}
export interface SendCompany { companyId: number; coCd: string }
export interface Prepared { uKey: string; recordId: string; rows: SendRow[] }

const all = { kind: 'all' } as const;
const GUID = /^[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{4}-[0-9A-Fa-f]{12}$/;
const run = (q: MetaQuery, s: { text: string; params: Record<string, unknown> }) => q(s.text, s.params);
const idOf = (v: RecordValue | undefined) => (typeof v === 'string' && /^\d{1,18}$/.test(v) ? Number(v) : typeof v === 'number' ? v : undefined);

/** The active companies the ERP feature names, with their ERP company code. */
export async function sendCompanies(q: MetaQuery, model: RuntimeModel): Promise<SendCompany[]> {
  const rows = (await q('SELECT company_id, company_code FROM crm_company WHERE is_active = true ORDER BY company_id', {})).recordset;
  return rows.filter(r => r.company_code != null && featureOnFor(model.bundle.features, SEND_FEATURE, String(r.company_code)))
    .map(r => ({ companyId: Number(r.company_id), coCd: String(r.company_code) }));
}

async function one(q: MetaQuery, shape: ObjectShape, companyId: number, id: number | undefined, lock = false): Promise<StoredRecord | undefined> {
  if (id === undefined) return undefined;
  const [row] = (await run(q, getStatement(shape, { companyId, actor: SEND_ACTOR }, all, id, lock))).recordset;
  return row ? recordOf(shape, row) : undefined;
}
async function list(q: MetaQuery, shape: ObjectShape, companyId: number, filter: Condition | undefined, ids?: number[], limit = 500): Promise<StoredRecord[]> {
  return (await run(q, listStatement(shape, { companyId, actor: SEND_ACTOR }, all, { limit, offset: 0 }, { filter, ids }))).recordset.map(r => recordOf(shape, r));
}
const waitingFilter = (def: SendObjectDef): Condition => ({ op: 'all', args: Object.entries(def.waiting).map(([field, value]) => ({ op: 'eq', field, value })) });

/** The ERP employee number of the record's owner (crm_user.erp_user_code), when the owner is a user of the company. */
async function empNo(q: MetaQuery, companyId: number, owner: RecordValue | undefined): Promise<string | null> {
  if (typeof owner !== 'string' || !GUID.test(owner)) return null;
  const [r] = (await q('SELECT erp_user_code FROM crm_user WHERE company_id = @company AND public_id = CAST(@id AS uuid)', { company: companyId, id: owner.toLowerCase() })).recordset;
  const code = r?.erp_user_code == null ? '' : String(r.erp_user_code).trim();
  return code || null;
}

/** The lines of an order, each with a line number (the relay row's U_Seq): a line without one gets the next, in id order. */
async function numberedLines(q: MetaQuery, cur: SendModel, companyId: number, orderId: string, at: Date): Promise<StoredRecord[]> {
  const shape = cur.shapes.order_item, tx = recordTx(q, at), scope = { companyId, actor: SEND_ACTOR };
  const items = (await list(q, shape, companyId, { op: 'eq', field: 'order', value: orderId })).sort((a, b) => Number(a.id) - Number(b.id));
  let next = Math.max(0, ...items.map(i => (typeof i.values.line_no === 'number' ? i.values.line_no : 0)));
  const out: StoredRecord[] = [];
  for (const item of items) {
    if (typeof item.values.line_no === 'number') { out.push(item); continue; }
    const locked = await one(q, shape, companyId, Number(item.id), true);
    out.push(locked ? await tx.update(shape, scope, locked, { line_no: ++next }) : item);
  }
  return out;
}

/** The relay rows of one record (its related records read in the same transaction). */
async function build(q: MetaQuery, cur: SendModel, def: SendObjectDef, c: SendCompany, rec: StoredRecord, base: SendBase, s: SendSettings, at: Date): Promise<Built> {
  const v = rec.values, account = cur.shapes.account;
  if (def.object === 'account') return accountRows(v, base);
  if (def.object === 'contract') {
    const acc = await one(q, account, c.companyId, idOf(v.account));
    const plans = await list(q, cur.shapes.payment_schedule, c.companyId, { op: 'eq', field: 'contract', value: rec.id });
    return contractRows(v, acc?.values ?? {}, plans.map(p => p.values), base);
  }
  const contract = await one(q, cur.shapes.contract, c.companyId, idOf(v.contract));
  const acc = await one(q, account, c.companyId, idOf(v.account) ?? idOf(contract?.values.account));
  const items = await numberedLines(q, cur, c.companyId, rec.id, at);
  const productIds = [...new Set(items.map(i => idOf(i.values.product)).filter((x): x is number => x !== undefined))];
  const products = productIds.length ? await list(q, cur.shapes.product, c.companyId, undefined, productIds) : [];
  const byId = new Map(products.map(p => [p.id, p.values]));
  return orderRows(v, items.map(i => ({ item: i.values, product: byId.get(String(i.values.product)) })), contract?.values, acc?.values, base, s);
}

/**
 * In one CRM transaction: the waiting records of one object in one company (at most `limit`), each with its relay key
 * (a PREPARED send left by a stopped run keeps its key) and rows. A record with an empty required value is refused now:
 * its error field names the relay columns, and nothing goes to 158.
 */
export async function prepareSends(q: MetaQuery, cur: SendModel, def: SendObjectDef, c: SendCompany, s: SendSettings, at: Date, limit = 100):
  Promise<{ prepared: Prepared[]; refused: number }> {
  await q(SEND_DDL[0], {}); await q(SEND_DDL[1], {});
  if (cur.check) await assertStillPublished(q, cur.check, 'shared');
  const shape = cur.shapes[def.object], tx = recordTx(q, at), scope = { companyId: c.companyId, actor: SEND_ACTOR };
  const out: Prepared[] = [];
  let refused = 0;
  for (const found of await list(q, shape, c.companyId, waitingFilter(def), undefined, limit)) {
    const rec = await one(q, shape, c.companyId, Number(found.id), true);
    if (!rec || Object.entries(def.waiting).some(([k, w]) => rec.values[k] !== w)) continue;
    const sends = (await q(`SELECT "u_key", "attempt", "state" FROM "crm_erp_send" WHERE "object_key" = @object AND "company_id" = @company AND "record_id" = @id ORDER BY "attempt" DESC`,
      { object: def.object, company: c.companyId, id: Number(rec.id) })).recordset;
    const open = sends.find(r => r.state === 'PREPARED');
    const uKey = open ? String(open.u_key) : sendKey(def, rec.id, (sends.length ? Number(sends[0].attempt) : 0) + 1);
    const base: SendBase = { coCd: c.coCd, uKey, empNo: await empNo(q, c.companyId, rec.values.owner_name), offsetMinutes: 540 };
    const b = await build(q, cur, def, c, rec, base, s, at);
    if (!b.ok) {
      await tx.update(shape, scope, rec, refusedValues(def, `ERP_SEND_MISSING ${b.missing.join(' ')}`));
      await q(`INSERT INTO "crm_erp_send" ("u_key", "company_id", "object_key", "record_id", "attempt", "state", "error_code", "prepared_at")
        VALUES (@key, @company, @object, @id, @attempt, 'REFUSED', @error, @at) ON CONFLICT ("u_key") DO UPDATE SET "state" = 'REFUSED', "error_code" = EXCLUDED."error_code"`,
        { key: uKey, company: c.companyId, object: def.object, id: Number(rec.id), attempt: Number(uKey.split('-').pop()), error: `MISSING ${b.missing.join(' ')}`.slice(0, 400), at });
      refused += 1; continue;
    }
    if (!open) await q(`INSERT INTO "crm_erp_send" ("u_key", "company_id", "object_key", "record_id", "attempt", "state", "prepared_at") VALUES (@key, @company, @object, @id, @attempt, 'PREPARED', @at)`,
      { key: uKey, company: c.companyId, object: def.object, id: Number(rec.id), attempt: Number(uKey.split('-').pop()), at });
    out.push({ uKey, recordId: rec.id, rows: b.rows });
  }
  return { prepared: out, refused };
}

/** After the rows are on 158: the send is SENT and the record shows it (only while it still waits). */
export async function markSent(q: MetaQuery, cur: SendModel, def: SendObjectDef, c: SendCompany, p: Prepared, at: Date): Promise<void> {
  const shape = cur.shapes[def.object], rec = await one(q, shape, c.companyId, Number(p.recordId), true);
  if (rec && Object.entries(def.waiting).every(([k, w]) => rec.values[k] === w)) await recordTx(q, at).update(shape, { companyId: c.companyId, actor: SEND_ACTOR }, rec, def.sent);
  await q(`UPDATE "crm_erp_send" SET "state" = 'SENT', "sent_at" = @at, "error_code" = NULL WHERE "u_key" = @key AND "state" = 'PREPARED'`, { key: p.uKey, at });
}

/** A failed write to 158: the send stays PREPARED (the next run tries again under the same key) with the failure's code. */
export async function markWriteFailed(q: MetaQuery, uKey: string, code: string): Promise<void> {
  await q(`UPDATE "crm_erp_send" SET "error_code" = @code WHERE "u_key" = @key AND "state" = 'PREPARED'`, { key: uKey, code: code.slice(0, 400) });
}

/** The sends of one object waiting for the ERP's answer, oldest first. */
export async function sentKeys(q: MetaQuery, def: SendObjectDef, limit = 500): Promise<{ uKey: string; companyId: number; recordId: string }[]> {
  await q(SEND_DDL[0], {}); await q(SEND_DDL[1], {});
  const rows = (await q(`SELECT "u_key", "company_id", "record_id" FROM "crm_erp_send" WHERE "object_key" = @object AND "state" = 'SENT' ORDER BY "sent_at", "u_key" LIMIT ${Math.trunc(limit)}`,
    { object: def.object })).recordset;
  return rows.map(r => ({ uKey: String(r.u_key), companyId: Number(r.company_id), recordId: String(r.record_id) }));
}

/** Writes the ERP's answer on the record (and an order's lines) and closes the send. A record no longer sent is left alone. */
export async function applyAnswer(q: MetaQuery, cur: SendModel, def: SendObjectDef, send: { uKey: string; companyId: number; recordId: string }, a: Answer, at: Date): Promise<boolean> {
  const shape = cur.shapes[def.object], scope = { companyId: send.companyId, actor: SEND_ACTOR }, tx = recordTx(q, at);
  const rec = await one(q, shape, send.companyId, Number(send.recordId), true);
  const still = rec && Object.entries(def.sent).every(([k, w]) => w === null || rec.values[k] === w);
  if (rec && still) {
    await tx.update(shape, scope, rec, a.values);
    if (a.lines?.length) {
      const itemShape = cur.shapes.order_item;
      for (const item of await list(q, itemShape, send.companyId, { op: 'eq', field: 'order', value: rec.id })) {
        const line = a.lines.find(l => l.seq === Number(item.values.line_no));
        const locked = line ? await one(q, itemShape, send.companyId, Number(item.id), true) : undefined;
        if (line && locked) await tx.update(itemShape, scope, locked, line.values);
      }
    }
  }
  await q(`UPDATE "crm_erp_send" SET "state" = 'ANSWERED', "answered_at" = @at, "error_code" = @code WHERE "u_key" = @key AND "state" = 'SENT'`,
    { key: send.uKey, at, code: a.ok ? null : 'ERP_REFUSED' });
  return !!still;
}

export const sendDefs = () => SEND_OBJECTS;
