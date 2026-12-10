// REQ-7: one HIRA prospects run for one company (design: /mnt/project-files/hira/심평원-잠재고객-설계.md).
//   1. the whole dental list (41, 51) is compared with the company's accounts and leads (hira-match.ts);
//   2. each clinic that is new becomes a lead (source HIRA, state NEW) with its owner from the ERP area owner table
//      (hira-assign.ts); an address-only match is made too, marked "check"; a duplicate is only recorded;
//   3. the run's own leads that are still NEW and whose owner nobody changed follow the area table (a new owner, or the
//      first owner of a lead that was unassigned); a clinic gone from the list marks its lead "possibly closed".
// A dry run (the default) decides and counts, and writes nothing. The feature hira_prospects must be on for the company.
import { importCheck } from '@dio-crm/engine';
import type { RecordValue, RuntimeModel } from '@dio-crm/engine';
import { featureOnFor } from '@dio-crm/contracts/metadata';
import type { MetaTransactional } from '../../database/crm-meta-version-store';
import type { ObjectShape } from '../../database/crm-obj-names';
import type { PublishedCheck } from '../../database/crm-meta-published';
import { assertStillPublished } from '../../database/crm-meta-published';
import { recordTx } from '../../database/crm-obj-store';
import * as store from '../../database/crm-hira-store';
import { HIRA_DENTAL_CLASSES, HOSPITAL_TYPE_OF_CLASS, HiraClinic, hiraClinicOf } from './hira-clinic';
import { addPlace, matchClinic, placeIndex } from './hira-match';
import { AREA_OWNER_TABLE, Assignment, areaOwnerRowOf, assignOwner, koreanDay, rowsInForce, stillOwner } from './hira-assign';
import type { AreaOwnerRow } from './hira-assign';
import { regionOf } from './hira-region';

export const HIRA_FEATURE = 'hira_prospects';
export interface HiraPublished { model: RuntimeModel; shape(objectKey: string): Promise<ObjectShape>; check?: PublishedCheck }
export interface HiraRunOptions { companyId: number; apply: boolean; runId: string; now?: () => Date; unassignedOwnerLogin?: string }
export interface HiraReport {
  company: number; apply: boolean; runId: string; items: number; clinics: number; skipped: number;
  duplicate: Record<string, number>; created: number; check: number; refused: Record<string, number>;
  assigned: number; unassigned: Record<string, number>; reassigned: number; closedSuspect: number; reopened: number; areaRows: number;
}
export class HiraRunError extends Error { constructor(readonly code: string) { super(code); this.name = 'HiraRunError'; } }

const bump = (m: Record<string, number>, k: string) => { m[k] = (m[k] ?? 0) + 1; };

function leadValues(model: RuntimeModel, c: HiraClinic, a: Assignment, fallback: string | null, check: boolean): Record<string, unknown> {
  const label = (code: { labelKey: string; code: string; parent?: string }) => ({ code: code.code, label: model.term(code.labelKey, 'ko-KR') ?? code.code, parent: code.parent });
  const region = regionOf(c.sidoName, c.districtName, { sido: model.codeValues('region_sido').map(label), sigungu: model.codeValues('region_sigungu').map(label) });
  return {
    hospital_name: c.name, status: 'NEW', lead_source: 'HIRA', encrypted_institution_code: c.code, hira_sggu_code: c.districtCode,
    owner_name: a.kind === 'OWNER' ? a.owner : fallback, hira_assign: a.kind === 'OWNER' ? 'AUTO' : 'UNASSIGNED',
    hira_check: check ? 'CHECK_NEEDED' : null, phone: c.phone, address: c.address, zip_code: c.zip, open_date: c.openDate,
    sido: region.sido, sigungu: region.sigungu, eupmyeondong: c.dong, hospital_type: HOSPITAL_TYPE_OF_CLASS[c.classCode] ?? null,
    doctor_count: c.doctors, specialist_count: c.specialists, website: c.website,
  };
}

export async function runHiraImport(db: MetaTransactional, published: () => Promise<HiraPublished | undefined>,
  items: readonly Record<string, unknown>[], o: HiraRunOptions): Promise<HiraReport> {
  const current = await published();
  if (!current) throw new HiraRunError('HIRA_NOTHING_PUBLISHED');
  const { model } = current;
  const missing = ['encrypted_institution_code', 'hira_sggu_code', 'hira_check', 'hira_assign'].filter(k => !model.field('lead', k));
  if (missing.length) throw new HiraRunError(`HIRA_FIELDS_MISSING ${missing.join(',')}`);
  const lead = await current.shape('lead'), account = await current.shape('account');
  const now = o.now ?? (() => new Date()), at = now(), mark = at.getTime(), company = o.companyId;
  const r: HiraReport = { company, apply: o.apply, runId: o.runId, items: items.length, clinics: 0, skipped: 0, duplicate: {}, created: 0, check: 0,
    refused: {}, assigned: 0, unassigned: {}, reassigned: 0, closedSuspect: 0, reopened: 0, areaRows: 0 };

  const seen = new Map<string, HiraClinic>();
  for (const item of items) {
    const c = hiraClinicOf(item);
    if (!c || !(HIRA_DENTAL_CLASSES as readonly string[]).includes(c.classCode) || seen.has(c.code)) { r.skipped += 1; continue; }
    seen.set(c.code, c);
  }
  r.clinics = seen.size;

  await db.transaction(async q => {
    const code = await store.companyCodeOf(q, company);
    if (!code || !featureOnFor(model.bundle.features, HIRA_FEATURE, code)) throw new HiraRunError('HIRA_FEATURE_OFF');
    if (o.apply) await store.ensureClinicTable(q);
    if (o.apply && current.check) await assertStillPublished(q, current.check, 'shared');
    const clinics = (o.apply || await store.clinicTableExists(q)) ? await store.readClinics(q, company) : new Map<string, store.ClinicRow>();
    const places = await store.readKnownPlaces(q, company, account, lead);
    const copies = await store.areaOwnerCopies(q, AREA_OWNER_TABLE);
    const areaRows = rowsInForce(copies.map(x => areaOwnerRowOf(x.data, x.flag, x.gone)).filter((x): x is AreaOwnerRow => !!x), code, koreanDay(at));
    r.areaRows = areaRows.length;
    const users = await store.usersByEmployeeNo(q, company), load = await store.hiraLoad(q, company, lead);
    const fallback = o.unassignedOwnerLogin ? await store.userByLogin(q, company, o.unassignedOwnerLogin) : null;
    if (o.unassignedOwnerLogin && !fallback) throw new HiraRunError('HIRA_UNASSIGNED_OWNER_UNKNOWN');
    const ix = placeIndex(places), tx = recordTx(q, at), scope = { companyId: company, actor: `hira:${o.runId}` };
    const ownerOf = (c: HiraClinic) => {
      const a = assignOwner(c.districtCode, areaRows, users, load);
      if (a.kind === 'OWNER') load.set(a.owner, (load.get(a.owner) ?? 0) + 1);
      return a;
    };

    for (const c of seen.values()) {
      const known = clinics.get(c.code);
      if (known?.leadId) { await follow(c, known); continue; }
      const m = matchClinic(c, ix);
      if (m.outcome === 'DUPLICATE') {
        bump(r.duplicate, m.by);
        if (o.apply) await store.writeClinic(q, { company, code: c.code, data: c, district: c.districtCode, outcome: 'DUPLICATE', matchedKind: m.place.kind,
          matchedId: m.place.id, leadId: null, assignedOwner: null, mark, at });
        continue;
      }
      const a = ownerOf(c);
      const checked = importCheck(model, 'lead', leadValues(model, c, a, fallback, m.outcome === 'CHECK'));
      if (!checked.ok) {
        for (const e of checked.errors) bump(r.refused, `${e.code} ${e.field}`);
        if (a.kind === 'OWNER') load.set(a.owner, (load.get(a.owner) ?? 1) - 1);
        if (o.apply) await store.writeClinic(q, { company, code: c.code, data: c, district: c.districtCode, outcome: 'REFUSED', matchedKind: null, matchedId: null,
          leadId: null, assignedOwner: null, mark, at });
        continue;
      }
      r.created += 1;
      if (m.outcome === 'CHECK') r.check += 1;
      if (a.kind === 'OWNER') r.assigned += 1; else bump(r.unassigned, a.reason);
      const owner = a.kind === 'OWNER' ? a.owner : fallback;
      let leadId: number | null = null;
      if (o.apply) leadId = Number((await tx.insert(lead, scope, checked.values)).id);
      addPlace(ix, { kind: 'lead', id: String(leadId ?? `new:${c.code}`), code: c.code, name: c.name, phone: c.phone, address: c.address });
      if (o.apply) await store.writeClinic(q, { company, code: c.code, data: c, district: c.districtCode, outcome: m.outcome === 'CHECK' ? 'CHECK' : 'NEW',
        matchedKind: m.outcome === 'CHECK' ? m.place.kind : null, matchedId: m.outcome === 'CHECK' ? m.place.id : null, leadId, assignedOwner: owner, mark, at });
    }
    if (o.apply) for (const id of await store.markGone(q, company, mark, at)) await setLead(id, v => (closable(v) ? { hira_check: 'CLOSED_SUSPECT' } : null), 'closedSuspect');
    else r.closedSuspect = [...clinics.values()].filter(k => k.leadId && !k.goneAt && !seen.has(k.code)).length;

    async function follow(c: HiraClinic, known: store.ClinicRow) {
      let owner = known.assignedOwner;
      const changed = await setLead(known.leadId as number, v => {
        const out: Record<string, RecordValue> = {};
        if (v.hira_check === 'CLOSED_SUSPECT') { out.hira_check = null; r.reopened += 1; }
        const untouched = (v.owner_name ?? null) === (known.assignedOwner ?? null);
        const keep = v.hira_assign === 'AUTO' && stillOwner(c.districtCode, areaRows, users, str(v.owner_name));
        if (v.status === 'NEW' && untouched && !keep && (v.hira_assign === 'AUTO' || v.hira_assign === 'UNASSIGNED')) {
          const a = assignOwner(c.districtCode, areaRows, users, load);
          const next = a.kind === 'OWNER' ? a.owner : fallback;
          if (next !== (v.owner_name ?? null) && (a.kind === 'OWNER' || v.hira_assign === 'AUTO')) {
            if (a.kind === 'OWNER') load.set(a.owner, (load.get(a.owner) ?? 0) + 1);
            out.owner_name = next; out.hira_assign = a.kind === 'OWNER' ? 'AUTO' : 'UNASSIGNED'; owner = next; r.reassigned += 1;
          }
        }
        return Object.keys(out).length ? out : null;
      });
      if (changed === 'GONE') owner = null;
      if (o.apply) await store.writeClinic(q, { company, code: c.code, data: c, district: c.districtCode, outcome: 'LINKED', matchedKind: null, matchedId: null,
        leadId: changed === 'GONE' ? null : known.leadId, assignedOwner: owner, mark, at });
    }
    async function setLead(id: number, decide: (v: Record<string, RecordValue>) => Record<string, RecordValue> | null, count?: 'closedSuspect'): Promise<'GONE' | 'SAME' | 'CHANGED'> {
      const before = await tx.getForUpdate(lead, scope, { kind: 'all' }, id);
      if (!before) return 'GONE';
      const change = decide(before.values);
      if (!change) return 'SAME';
      if (count) r[count] += 1;
      if (o.apply) await tx.update(lead, scope, before, change);
      return 'CHANGED';
    }
  });
  return r;
}

const str = (v: RecordValue | undefined) => (v === null || v === undefined ? null : String(v));
const closable = (v: Record<string, RecordValue>) => v.status !== 'CONVERTED' && v.hira_sync_exclude_yn !== true && v.hira_check !== 'CLOSED_SUSPECT';
