// Workflow enforcement (F4-2) on the SQLite fake: the state changes only through a transition's action, checked after the
// lock inside the transaction; a workflow that is off behaves exactly as before. Synthetic: no SQL Server is involved.
import { LEAD, caller, engineFixture, leadApprovalOff, readMetadata } from '../../../test/support/engine-fixture';
// The other objects' actions (F16 contract, opportunity) keep their features; only the lead conversion switch is fixed here.
const otherFeatures = () => JSON.parse(readMetadata().find(f => f.path === 'metadata/features.json')?.content ?? '{"items":[]}').items
  .filter((f: { key: string }) => f.key !== 'lead_conversion');

type File = { path: string; content: string };
const set = (to: string, more: Record<string, unknown> = {}) => [{ kind: 'update-self', key: 'done', values: { status: { from: 'value', value: to }, ...more } }];
const act = (key: string, steps: unknown[], extra: Record<string, unknown> = {}) => ({ key, labelKey: 'lead.label', featureKey: 'lead_conversion', permission: 'lead.convert', confirmKey: 'lead.label', enabled: true, condition: { op: 'not', arg: { op: 'eq', field: 'status', value: 'CONVERTED' } }, steps, ...extra });
const ACTIONS = [
  act('visit', set('FIRST_VISIT')),
  act('meet', set('KEYMAN_MEETING')),
  act('exclude', set('CONTACT_EXCLUDED', { exclusion_reason: { from: 'input', input: 'reason' } }), { inputs: [{ key: 'reason', labelKey: 'lead.label', type: 'text', required: true, maxLength: 200 }] }),
  act('finish', set('CONVERTED')),
  act('back', set('NEW')),
  act('note', [{ kind: 'update-self', key: 'done', values: { phone: { from: 'value', value: '02-9' } } }]),
];
const eq = (s: string) => ({ op: 'eq', field: 'status', value: s });
const WORKFLOW = { enabled: true, entity: 'lead', startState: 'NEW', states: ['NEW', 'FIRST_VISIT', 'KEYMAN_MEETING', 'CONTACT_EXCLUDED', 'CONVERTED'], transitions: [
  { from: 'NEW', to: 'FIRST_VISIT', actionKey: 'visit', guard: eq('NEW') },
  { from: 'FIRST_VISIT', to: 'KEYMAN_MEETING', actionKey: 'meet', guard: eq('FIRST_VISIT') },
  { from: 'KEYMAN_MEETING', to: 'CONVERTED', actionKey: 'finish', guard: { op: 'not', arg: { op: 'isEmpty', field: 'keyman_school' } } },
  ...['NEW', 'FIRST_VISIT', 'KEYMAN_MEETING'].map(from => ({ from, to: 'CONTACT_EXCLUDED', actionKey: 'exclude', guard: eq(from) })),
  { from: 'FIRST_VISIT', to: 'NEW', actionKey: 'back', guard: eq('FIRST_VISIT') },
] };
function files(enabled = true, workflow: unknown = WORKFLOW): File[] {
  const drop = new Set(['metadata/features.json', 'metadata/objects/lead/actions.json', 'metadata/objects/lead/workflow.json']);
  const out = [...leadApprovalOff(readMetadata()).filter(f => !drop.has(f.path) && !f.path.startsWith('metadata/objects/lead/actions/')),
    { path: 'metadata/features.json', content: JSON.stringify({ items: [...otherFeatures(), { key: 'lead_conversion', enabled: true }] }) },
    { path: 'metadata/objects/lead/actions.json', content: JSON.stringify({ entity: 'lead', actions: ACTIONS }) }];
  out.push({ path: 'metadata/objects/account/actions.json', content: JSON.stringify({ entity: 'account', actions: [act('spawn', [{ kind: 'create', key: 'lead', object: 'lead', values: { hospital_name: { from: 'self', field: 'name' } } }], { condition: { op: 'not', arg: { op: 'isEmpty', field: 'name' } } })] }) });
  if (workflow) out.push({ path: 'metadata/objects/lead/workflow.json', content: JSON.stringify({ ...(workflow as object), enabled }) });
  return out;
}
const rep = caller('u1', 1, { permissions: ['lead.convert'] });
const status = async (api: any, id: string) => (await api.get(rep, 'lead', id)).values.status;

describe('engine API: workflow enforcement (F4-2)', () => {
  it('a new record starts in the start state; another state is refused', async () => {
    const { api } = await engineFixture(files());
    expect((await api.create(rep, 'lead', { hospital_name: 'H1' })).values.status).toBe('NEW');
    expect((await api.create(rep, 'lead', { hospital_name: 'H1', status: 'NEW' })).values.status).toBe('NEW');
    await expect(api.create(rep, 'lead', { hospital_name: 'H1', status: 'KEYMAN_MEETING' })).rejects.toMatchObject({ status: 400, code: 'STATE_CHANGE_NEEDS_ACTION' });
  });

  it('a direct edit of the state is refused and writes nothing; the same state with other fields is fine', async () => {
    const { api } = await engineFixture(files());
    const lead = await api.create(rep, 'lead', { ...LEAD, owner_name: 'u1' });
    await expect(api.update(rep, 'lead', lead.id, { status: 'CONVERTED', phone: '02-1' })).rejects.toMatchObject({ status: 400, code: 'STATE_CHANGE_NEEDS_ACTION' });
    expect((await api.get(rep, 'lead', lead.id)).values).toMatchObject({ status: 'NEW', phone: null });
    expect((await api.update(rep, 'lead', lead.id, { status: 'NEW', phone: '02-1' })).values).toMatchObject({ status: 'NEW', phone: '02-1' });
  });

  it('actions move along transitions only: from-state, guard, one action on several transitions, nothing written on refusal', async () => {
    const { api } = await engineFixture(files());
    const lead = await api.create(rep, 'lead', { ...LEAD, owner_name: 'u1', keyman_surname: 'Kim' });
    await expect(api.action(rep, 'lead', lead.id, 'meet', {})).rejects.toMatchObject({ status: 400, code: 'TRANSITION_NOT_ALLOWED' });
    expect((await api.action(rep, 'lead', lead.id, 'visit', {})).values.status).toBe('FIRST_VISIT');
    expect((await api.action(rep, 'lead', lead.id, 'back', {})).values.status).toBe('NEW');
    await api.action(rep, 'lead', lead.id, 'visit', {});
    await api.action(rep, 'lead', lead.id, 'meet', {});
    await expect(api.action(rep, 'lead', lead.id, 'finish', {})).rejects.toMatchObject({ status: 400, code: 'TRANSITION_NOT_ALLOWED' });
    expect(await status(api, lead.id)).toBe('KEYMAN_MEETING');
    await expect(api.action(rep, 'lead', lead.id, 'exclude', {})).rejects.toMatchObject({ status: 400, code: 'INVALID_ACTION_INPUT' });
    expect((await api.action(rep, 'lead', lead.id, 'exclude', { reason: 'closed' })).values).toMatchObject({ status: 'CONTACT_EXCLUDED', exclusion_reason: 'closed' });
    await expect(api.action(rep, 'lead', lead.id, 'visit', {})).rejects.toMatchObject({ status: 400, code: 'TRANSITION_NOT_ALLOWED' });
    expect((await api.history(rep, 'lead', lead.id)).changes.filter((c: any) => c.field === 'status').map((c: any) => c.to))
      .toEqual(['NEW', 'FIRST_VISIT', 'NEW', 'FIRST_VISIT', 'KEYMAN_MEETING', 'CONTACT_EXCLUDED']);
  });

  it('the guard reads the locked row: a filled field opens the transition', async () => {
    const { api } = await engineFixture(files());
    // keyman_surname: the repository rule needs it from the key person meeting on (F10-6); keyman_school opens finish.
    const lead = await api.create(rep, 'lead', { ...LEAD, owner_name: 'u1', keyman_surname: 'Kim', keyman_school: 'S' });
    await api.action(rep, 'lead', lead.id, 'visit', {});
    await api.action(rep, 'lead', lead.id, 'meet', {});
    expect((await api.action(rep, 'lead', lead.id, 'finish', {})).values.status).toBe('CONVERTED');
  });

  it('a record an action creates in a workflow object starts in the start state', async () => {
    const { api } = await engineFixture(files());
    const acc = await api.create(rep, 'account', { name: 'H9' });
    const r = await api.action(rep, 'account', acc.id, 'spawn', {});
    expect((await api.get(rep, 'lead', r.created.lead!)).values).toMatchObject({ hospital_name: 'H9', status: 'NEW' });
  });

  it('an action on no transition runs when it leaves the state alone', async () => {
    const { api } = await engineFixture(files());
    const lead = await api.create(rep, 'lead', { ...LEAD, owner_name: 'u1' });
    expect((await api.action(rep, 'lead', lead.id, 'note', {})).values).toMatchObject({ status: 'NEW', phone: '02-9' });
  });

  it('two requests at once from the same state: the second sees the first one\'s state after the lock and is refused', async () => {
    const { api, db } = await engineFixture(files());
    // The fake has no row locks; queue its transactions the way the update lock queues them on SQL Server.
    const run = db.transaction.bind(db);
    let queue: Promise<unknown> = Promise.resolve();
    (db as any).transaction = (work: any) => { const next = queue.then(() => run(work)); queue = next.catch(() => undefined); return next; };
    const lead = await api.create(rep, 'lead', { ...LEAD, owner_name: 'u1' });
    const both = await Promise.allSettled([api.action(rep, 'lead', lead.id, 'exclude', { reason: 'x' }), api.action(rep, 'lead', lead.id, 'visit', {})]);
    expect(both.map(r => r.status)).toEqual(['fulfilled', 'rejected']);
    expect((both[1] as PromiseRejectedResult).reason).toMatchObject({ status: 400, code: 'TRANSITION_NOT_ALLOWED' });
    expect(await status(api, lead.id)).toBe('CONTACT_EXCLUDED');
    const other = await api.create(rep, 'lead', { ...LEAD, owner_name: 'u1' });
    const twice = await Promise.allSettled([api.action(rep, 'lead', other.id, 'visit', {}), api.action(rep, 'lead', other.id, 'visit', {})]);
    expect(twice.map(r => r.status)).toEqual(['fulfilled', 'rejected']);
    expect((await api.history(rep, 'lead', other.id)).changes.filter((c: any) => c.field === 'status').map((c: any) => c.to)).toEqual(['NEW', 'FIRST_VISIT']);
  });
});

describe('engine API: a workflow that is off or missing changes nothing (F4-2 regression)', () => {
  for (const [name, f] of [['enabled: false', () => files(false)], ['no workflow.json', () => files(true, null)]] as const) {
    it(`${name}: direct state edits and any action run as before`, async () => {
      const { api } = await engineFixture(f());
      // F10-6: the key person's surname is required from the key person meeting on.
      expect((await api.create(rep, 'lead', { hospital_name: 'H1', status: 'KEYMAN_MEETING', keyman_surname: 'Kim' })).values.status).toBe('KEYMAN_MEETING');
      const lead = await api.create(rep, 'lead', { ...LEAD, owner_name: 'u1', keyman_surname: 'Kim' });
      expect((await api.update(rep, 'lead', lead.id, { status: 'CONTACT_EXCLUDED' })).values.status).toBe('CONTACT_EXCLUDED');
      expect((await api.action(rep, 'lead', lead.id, 'finish', {})).values.status).toBe('CONVERTED');
    });
  }
});
