// A request opened before the object's approval settings were removed or changed (F5-3): the record stays locked while it is
// PENDING, the panel still shows it, and it can still be decided or withdrawn. SQLite fake, virtual org chart. SYNTHETIC.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { caller, editJson, engineFixture, LEAD_APPROVAL, readMetadata } from '../../../test/support/engine-fixture';
import { decideApproval } from './engine-approval-decide';

const chart = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../metadata/security/org/virtual_domestic_sales.json'), 'utf8'));
const rep = caller('v-sales-gangnam-1', -1, { roles: ['SALES_REP'] }), head = caller('v-br-gangnam-head', -1, { roles: ['BRANCH_MANAGER'] });
const REASON = { reason: 'duplicate hospital' };
/** The repository settings without the lead approval (the revert grant stays: P6 is not under test here). */
const noApproval = () => readMetadata({ security: true }).filter(f => f.path !== LEAD_APPROVAL);
/** The lead approval with its policy narrowed to reverts only: exclusion no longer goes to approval. */
const revertsOnly = () => editJson(readMetadata({ security: true }), LEAD_APPROVAL, doc => { doc.policies[0].actionKeys = doc.policies[0].actionKeys.filter((k: string) => k !== 'exclude'); });

async function asked() {
  const f = await engineFixture(readMetadata({ security: true }), { approved: async () => chart });
  const api = f.api as any;
  const lead = await api.create(rep, 'lead', { hospital_name: 'Orphan' });
  const { approval } = await api.action(rep, 'lead', lead.id, 'exclude', REASON);
  // Removing or narrowing approval is a widening (D09): published as an admin would, acknowledging exactly what is refused.
  const publish = async (files: any[]) => {
    const id = await f.versions.stage(files, 'test');
    const refused = await f.versions.publish(id, 'test').then(() => undefined, (e: any) => e);
    expect(refused?.code).toBe('INCOMPATIBLE');
    expect(refused.widenings.length).toBeGreaterThan(0);
    expect(refused.widenings.every((w: any) => w.to.kind === 'approval-removed')).toBe(true);
    await f.versions.publish(id, 'test', { acknowledged: refused.widenings });
  };
  return { ...f, api, lead, publish, requestId: approval.requestId as string };
}

describe('engine API: a request whose approval settings went away (F5-3)', () => {
  for (const [name, files] of [['removed', noApproval], ['changed', revertsOnly]] as const) {
    it(`settings ${name}: the record stays locked and the panel shows the request`, async () => {
      const { api, lead, requestId, publish } = await asked();
      await publish(files());
      await expect(api.update(rep, 'lead', lead.id, { phone: '010' })).rejects.toMatchObject({ status: 409, code: 'APPROVAL_PENDING' });
      await expect(api.action(rep, 'lead', lead.id, 'exclude', REASON)).rejects.toMatchObject({ status: 409, code: 'APPROVAL_PENDING' });
      await expect(api.action(head, 'lead', lead.id, 'to_first_visit', {})).rejects.toMatchObject({ status: 409, code: 'APPROVAL_PENDING' });
      const available = await api.available(rep, 'lead', lead.id);
      expect(available).toMatchObject({ actions: [], approvalActions: [], pending: { requestId, isRequester: true } });
      expect((await api.get(rep, 'lead', lead.id)).values.status).toBe('NEW');
    });
  }

  it('settings removed: the head can still reject, and the record is free again', async () => {
    const { api, lead, requestId, publish } = await asked();
    await publish(noApproval());
    expect((await decideApproval(api, head, requestId, 'reject', { reason: 'no' })).request.status).toBe('REJECTED');
    expect((await api.update(rep, 'lead', lead.id, { phone: '010' })).values.phone).toBe('010');
    // Without approval settings the action now runs at once.
    expect((await api.action(rep, 'lead', lead.id, 'exclude', REASON)).values.status).toBe('CONTACT_EXCLUDED');
  });

  it('settings removed: the requester can still withdraw', async () => {
    const { api, lead, requestId, publish } = await asked();
    await publish(noApproval());
    expect((await decideApproval(api, rep, requestId, 'cancel', {})).request.status).toBe('CANCELLED');
    expect((await api.available(rep, 'lead', lead.id)).pending).toBeNull();
  });

  it('settings removed: the head can still approve; the action runs as the requester', async () => {
    const { api, lead, requestId, publish } = await asked();
    await publish(noApproval());
    const done = await decideApproval(api, head, requestId, 'approve', {});
    expect(done).toMatchObject({ request: { status: 'APPROVED' }, record: { values: { status: 'CONTACT_EXCLUDED' } } });
    expect((await api.history(rep, 'lead', lead.id)).changes.filter((c: any) => c.field === 'status').map((c: any) => c.by)).toEqual(['v-sales-gangnam-1', 'v-sales-gangnam-1']);
  });
});
