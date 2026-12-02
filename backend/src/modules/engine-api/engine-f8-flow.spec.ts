// The F8 real-database check's flow (scripts/meta-db/run-f8-check.mjs) on the SQLite fake, with the virtual org chart of
// company -1 and the repository settings: the repository field inflow_source takes a value; the field editor adds a field, the publish adds its column, the engine writes and
// reads it; hiding it refuses a new value (FIELD_RETIRED) and keeps the old one, showing it takes values again; a rollback returns the repository fields
// and adding the same key again starts a new column: the retired one keeps its old values out of sight. SYNTHETIC.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AdminVersions, FieldAdmin } from '@dio-crm/engine';
import { caller, editJson, engineFixture, readMetadata } from '../../../test/support/engine-fixture';

const chart = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../metadata/security/org/virtual_domestic_sales.json'), 'utf8'));
const ADMIN = { userId: 'f8-check', permissions: ['config.edit', 'config.publish.scope'] };
const L = (ko: string, en: string) => ({ 'ko-KR': ko, 'en-US': en });
const ADD = { op: 'add', field: { key: 'f8_check_note', type: 'text', maxLength: 200 }, labels: L('F8 check (ko)', 'F8 check'), place: [{ screen: 'detail', section: 'info' }] };

describe('F8 flow on company -1 (synthetic twin of run-f8-check.mjs)', () => {
  it('adds a field and its column, writes and reads it, hides it, rolls back, adds it again on a new column', async () => {
    // The settings as F8 had them: inflow_source shown (F10-6 hides it, decided 2026-12-02).
    const f8 = editJson(readMetadata({ security: true }), 'metadata/objects/lead/fields.json', d => { delete d.fields.find((f: any) => f.key === 'inflow_source').deprecated; });
    const { api, versions } = await engineFixture(f8, { approved: async () => chart });
    const fields = new FieldAdmin(versions), admin = new AdminVersions(versions);
    const rep = caller('v-sales-gangnam-1', -1, { roles: ['SALES_REP'] });
    const repo = (await versions.published())!.id;
    const stage = async (changes: unknown[]) => (await fields.stage('lead', { changes, baseVersionId: (await versions.published())!.id, note: 'F8' }, ADMIN)).id;
    const sample = await api.create(rep, 'lead', { hospital_name: 'F8 sample', inflow_source: 'WEB' });
    expect((await api.get(rep, 'lead', sample.id)).values.inflow_source).toBe('WEB');
    await expect(api.update(rep, 'lead', sample.id, { inflow_source: 'NOPE' })).rejects.toMatchObject({ status: 400, code: 'INVALID_RECORD' });
    await expect(api.create(rep, 'lead', { hospital_name: 'F8', f8_check_note: 'x' })).rejects.toMatchObject({ status: 400, code: 'INVALID_RECORD' });
    await admin.publish(await stage([ADD]), ADMIN);
    const lead = await api.create(rep, 'lead', { hospital_name: 'F8', f8_check_note: 'first' });
    expect((await api.get(rep, 'lead', lead.id)).values.f8_check_note).toBe('first');
    expect(((await api.ui(rep, 'lead', 'en-US')) as any).fields.find((f: any) => f.key === 'f8_check_note').label).toBe('F8 check');
    await admin.publish(await stage([{ op: 'hide', key: 'f8_check_note' }]), ADMIN);
    await expect(api.update(rep, 'lead', lead.id, { f8_check_note: 'second' })).rejects.toMatchObject({ status: 400, code: 'INVALID_RECORD', errors: [{ code: 'FIELD_RETIRED', field: 'f8_check_note' }] });
    expect((await api.get(rep, 'lead', lead.id)).values.f8_check_note).toBe('first');
    await expect(fields.stage('lead', { changes: [{ op: 'hide', key: 'owner_name' }], baseVersionId: (await versions.published())!.id }, ADMIN)).rejects.toMatchObject({ code: 'FIELD_EDIT_NOT_ALLOWED' });
    await admin.publish(await stage([{ op: 'show', key: 'f8_check_note' }]), ADMIN);
    expect((await api.update(rep, 'lead', lead.id, { f8_check_note: 'second' })).values.f8_check_note).toBe('second');
    for (let i = 0; i < 3; i += 1) await admin.rollback(ADMIN);
    expect((await versions.published())!.id).toBe(repo);
    expect((await fields.read('lead', ADMIN)).fields.some(f => f.key === 'f8_check_note')).toBe(false);
    await admin.publish(await stage([ADD]), ADMIN);
    expect((await api.get(rep, 'lead', lead.id)).values.f8_check_note).toBeNull();
  });
});
