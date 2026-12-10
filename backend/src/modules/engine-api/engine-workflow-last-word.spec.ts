// The engine's last word under a workflow (F4-2 review): if a published bundle ever let an action land on a state other
// than its transition's `to`, or create a record outside the start state, the transaction rolls back and nothing is written.
// The load checks (W01, W06) stop such bundles, so the engine functions are replaced here to get past them. Synthetic.
import { LEAD, caller, engineFixture, leadApprovalOff, readMetadata } from '../../../test/support/engine-fixture';
// The other objects' actions (F16 contract, opportunity) keep their features; only the lead conversion switch is fixed here.
const otherFeatures = () => JSON.parse(readMetadata().find(f => f.path === 'metadata/features.json')?.content ?? '{"items":[]}').items
  .filter((f: { key: string }) => f.key !== 'lead_conversion');

const mockState: { wrongTo?: boolean; createAs?: string } = {};
jest.mock('@dio-crm/engine', () => {
  const real = jest.requireActual('@dio-crm/engine');
  return {
    ...real,
    transitionFor: (...args: any[]) => {
      const r = real.transitionFor(...args);
      return mockState.wrongTo && r.ok && r.transition ? { ok: true, transition: { ...r.transition, to: 'KEYMAN_MEETING' } } : r;
    },
    flowStepSources: (model: any, objectKey: string, sources: any) =>
      (mockState.createAs ? { ...sources, status: { from: 'value', value: mockState.createAs } } : real.flowStepSources(model, objectKey, sources)),
  };
});

const act = (key: string, steps: unknown[]) => ({ key, labelKey: 'lead.label', featureKey: 'lead_conversion', permission: 'lead.convert', confirmKey: 'lead.label', enabled: true, condition: { op: 'not', arg: { op: 'isEmpty', field: 'status' } }, steps });
const WORKFLOW = { enabled: true, entity: 'lead', startState: 'NEW', states: ['NEW', 'FIRST_VISIT', 'KEYMAN_MEETING', 'CONTACT_EXCLUDED', 'CONVERTED'], transitions: [
  { from: 'NEW', to: 'FIRST_VISIT', actionKey: 'visit', guard: { op: 'eq', field: 'status', value: 'NEW' } },
  { from: 'FIRST_VISIT', to: 'KEYMAN_MEETING', actionKey: 'meet', guard: { op: 'eq', field: 'status', value: 'FIRST_VISIT' } },
  { from: 'KEYMAN_MEETING', to: 'CONVERTED', actionKey: 'finish', guard: { op: 'eq', field: 'status', value: 'KEYMAN_MEETING' } },
  { from: 'NEW', to: 'CONTACT_EXCLUDED', actionKey: 'out', guard: { op: 'eq', field: 'status', value: 'NEW' } },
] };
const visit = act('visit', [
  { kind: 'create', key: 'acc', object: 'account', values: { name: { from: 'self', field: 'hospital_name' } } },
  { kind: 'update-self', key: 'done', values: { status: { from: 'value', value: 'FIRST_VISIT' } } },
]);
const spawn = { ...act('spawn', [{ kind: 'create', key: 'lead', object: 'lead', values: { hospital_name: { from: 'self', field: 'name' } } }]), condition: { op: 'not', arg: { op: 'isEmpty', field: 'name' } } };
const set = (to: string) => [{ kind: 'update-self', key: 'done', values: { status: { from: 'value', value: to } } }];
function files() {
  const drop = new Set(['metadata/features.json', 'metadata/objects/lead/actions.json', 'metadata/objects/lead/workflow.json']);
  return [...leadApprovalOff(readMetadata()).filter(f => !drop.has(f.path) && !f.path.startsWith('metadata/objects/lead/actions/')),
    { path: 'metadata/features.json', content: JSON.stringify({ items: [...otherFeatures(), { key: 'lead_conversion', enabled: true }] }) },
    { path: 'metadata/objects/lead/actions.json', content: JSON.stringify({ entity: 'lead', actions: [visit, act('meet', set('KEYMAN_MEETING')), act('finish', set('CONVERTED')), act('out', set('CONTACT_EXCLUDED'))] }) },
    { path: 'metadata/objects/account/actions.json', content: JSON.stringify({ entity: 'account', actions: [spawn] }) },
    { path: 'metadata/objects/lead/workflow.json', content: JSON.stringify(WORKFLOW) }];
}
const rep = caller('u1', 1, { permissions: ['lead.convert'] });
const count = async (api: any, object: string) => (await api.list(rep, object, {})).items.length;

describe('engine API: the workflow\'s last word after the steps ran (F4-2 review)', () => {
  afterEach(() => { delete mockState.wrongTo; delete mockState.createAs; });

  it('an action that lands on a state other than its transition target is refused and every step is rolled back', async () => {
    const { api } = await engineFixture(files());
    const lead = await api.create(rep, 'lead', { ...LEAD, owner_name: 'u1' });
    const accounts = await count(api, 'account');
    mockState.wrongTo = true;
    await expect(api.action(rep, 'lead', lead.id, 'visit', {})).rejects.toMatchObject({ status: 400, code: 'TRANSITION_NOT_ALLOWED' });
    expect(await count(api, 'account')).toBe(accounts);
    expect((await api.get(rep, 'lead', lead.id)).values.status).toBe('NEW');
    expect((await api.history(rep, 'lead', lead.id)).changes.filter((c: any) => c.field === 'status').map((c: any) => c.to)).toEqual(['NEW']);
    delete mockState.wrongTo;
    expect((await api.action(rep, 'lead', lead.id, 'visit', {})).values.status).toBe('FIRST_VISIT');
    expect(await count(api, 'account')).toBe(accounts + 1);
  });

  it('a create step that would make a record outside the start state is refused and nothing is written', async () => {
    const { api } = await engineFixture(files());
    const acc = await api.create(rep, 'account', { name: 'H9' });
    const leads = await count(api, 'lead');
    mockState.createAs = 'KEYMAN_MEETING';
    await expect(api.action(rep, 'account', acc.id, 'spawn', {})).rejects.toMatchObject({ status: 400, code: 'STATE_CHANGE_NEEDS_ACTION' });
    expect(await count(api, 'lead')).toBe(leads);
  });
});
