// The F7 real-database check's flow (scripts/meta-db/run-f7-check.mjs) on the SQLite fake, with the virtual org chart of
// company -1 as the approved chart and the repository settings: the lead rules refuse through the engine API, the rule
// editor stages and publishes an ACTION rule on its base (a loosening one is refused), the rule turns conversion off until
// the business number is filled, and a rollback returns the repository rules. SYNTHETIC.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { AdminVersions, RuleAdmin } from '@dio-crm/engine';
import { caller, engineFixture, readMetadata } from '../../../test/support/engine-fixture';

const chart = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../metadata/security/org/virtual_domestic_sales.json'), 'utf8'));
const ADMIN = { userId: 'f7-check', permissions: ['config.edit', 'config.publish.scope'] };
const OFF = { id: 'f7_needs_business_no', trigger: 'ACTION', condition: { op: 'isEmpty', field: 'business_no' }, effects: [{ target: 'convert', actionEnabled: false }], errorKey: 'lead.rule.f7_needs_business_no' };
const MSG = { 'lead.rule.f7_needs_business_no': { 'ko-KR': 'F7 check (ko)', 'en-US': 'F7 check' } };

describe('F7 flow on company -1 (synthetic twin of run-f7-check.mjs)', () => {
  it('refuses by the repository rules, stages and publishes an ACTION rule, turns conversion off, rolls back', async () => {
    const { api, versions } = await engineFixture(readMetadata({ security: true }), { approved: async () => chart });
    const rules = new RuleAdmin(versions), admin = new AdminVersions(versions);
    const rep = caller('v-sales-gangnam-1', -1, { roles: ['SALES_REP'] });
    const toKeymanMeeting = async (id: string) => { for (const k of ['to_first_visit', 'to_keyman_meeting']) await api.action(rep, 'lead', id, k, {}); };
    expect(((await api.ui(rep, 'lead', 'en-US')) as any).rules.map((r: any) => r.id)).toEqual(['converted_lock', 'keyman_name']);
    await expect(api.create(rep, 'lead', { hospital_name: 'F7', keyman_mobile: '010' })).rejects.toMatchObject({ status: 400, code: 'RULE_REFUSED' });
    const lead = await api.create(rep, 'lead', { hospital_name: 'F7', keyman_surname: 'Check', keyman_mobile: '010' });
    await expect(api.update(rep, 'lead', lead.id, { keyman_surname: null })).rejects.toMatchObject({ code: 'RULE_REFUSED' });
    await toKeymanMeeting(lead.id);
    expect((await api.action(rep, 'lead', lead.id, 'convert', {})).values.status).toBe('CONVERTED');
    await expect(api.update(rep, 'lead', lead.id, { phone: '02' })).rejects.toMatchObject({ status: 400, code: 'RULE_REFUSED' });
    expect((await api.update(rep, 'lead', lead.id, { sido: 'F7' })).values.sido).toBe('F7');
    const m = await rules.read('lead', ADMIN, 'ko-KR');
    await expect(rules.read('lead', { userId: 'x', permissions: ['config.publish.scope'] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(rules.stage('lead', { rules: [...m.rules, { ...OFF, effects: [{ target: 'convert', actionEnabled: true }] }], messages: MSG, baseVersionId: m.publishedVersionId }, ADMIN))
      .rejects.toMatchObject({ code: 'INVALID_METADATA' });
    const id = await rules.stage('lead', { rules: [...m.rules, OFF], messages: MSG, baseVersionId: m.publishedVersionId, note: 'F7' }, ADMIN);
    expect((await versions.version(id))!.baseId).toBe(m.publishedVersionId);
    await admin.publish(id, ADMIN);
    const other = await api.create(rep, 'lead', { hospital_name: 'F7 off', keyman_surname: 'Check' });
    await toKeymanMeeting(other.id);
    const avail = await api.available(rep, 'lead', other.id);
    expect([avail.actions.includes('convert'), avail.ruleOff]).toEqual([false, [{ action: 'convert', rules: [OFF.id] }]]);
    await expect(api.action(rep, 'lead', other.id, 'convert', {})).rejects.toMatchObject({ status: 409, code: 'RULE_ACTION_OFF' });
    await api.update(rep, 'lead', other.id, { business_no: '000' });
    expect((await api.available(rep, 'lead', other.id)).actions).toContain('convert');
    expect((await admin.rollback(ADMIN)).id).toBe(m.publishedVersionId);
    expect((await rules.read('lead', ADMIN)).rules.map(r => r.id)).toEqual(['converted_lock', 'keyman_name']);
  });
});
