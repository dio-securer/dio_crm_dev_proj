// Engine actions (F3-6 step 3) on the SQLite fake: steps in one transaction, permission, condition, all-or-nothing.
import { LEAD, caller, engineFixture, readMetadata, leadWorkflowOff } from '../../../test/support/engine-fixture';

type File = { path: string; content: string };
const CONVERT = {
  key: 'convert', labelKey: 'lead.label', featureKey: 'lead_conversion', permission: 'lead.convert', confirmKey: 'lead.label', enabled: true,
  condition: { op: 'not', arg: { field: 'status', op: 'eq', value: 'CONVERTED' } },
  inputs: [{ key: 'existing_account', labelKey: 'lead.label', type: 'reference', referenceObject: 'account', required: false },
    { key: 'opportunity_name', labelKey: 'lead.label', type: 'text', required: false, maxLength: 200 }],
  steps: [
    { kind: 'create', key: 'account', object: 'account', onlyIfEmpty: 'existing_account', values: { name: { from: 'self', field: 'hospital_name' }, phone: { from: 'self', field: 'phone' } } },
    { kind: 'create', key: 'contact', object: 'contact', values: { account: { from: 'input', input: 'existing_account', otherwise: { from: 'step', step: 'account' } }, surname: { from: 'self', field: 'keyman_surname' } } },
    { kind: 'create', key: 'opportunity', object: 'opportunity', values: { name: { from: 'input', input: 'opportunity_name', otherwise: { from: 'self', field: 'hospital_name' } },
      account: { from: 'input', input: 'existing_account', otherwise: { from: 'step', step: 'account' } }, stage: { from: 'value', value: 'DISCOVERY' }, source_lead: { from: 'record' } } },
    { kind: 'update-self', key: 'done', values: { status: { from: 'value', value: 'CONVERTED' }, converted_account: { from: 'input', input: 'existing_account', otherwise: { from: 'step', step: 'account' } },
      converted_contact: { from: 'step', step: 'contact' }, converted_opportunity: { from: 'step', step: 'opportunity' } } },
  ],
};
function files(action: any = CONVERT, base: File[] = leadWorkflowOff(readMetadata())): File[] {
  const a = structuredClone(action);
  // The other objects' actions (F16 contract, opportunity) keep their features; only the lead conversion switch is fixed here.
  const others = JSON.parse(base.find(f => f.path === 'metadata/features.json')?.content ?? '{"items":[]}').items.filter((f: { key: string }) => f.key !== 'lead_conversion');
  return [...base.filter(f => f.path !== 'metadata/features.json' && f.path !== 'metadata/objects/lead/actions.json' && f.path !== 'metadata/objects/lead/workflow.json' && !f.path.startsWith('metadata/objects/lead/actions/')), { path: 'metadata/features.json', content: JSON.stringify({ items: [...others, { key: 'lead_conversion', enabled: true }] }) },
    { path: 'metadata/objects/lead/actions.json', content: JSON.stringify({ entity: 'lead', actions: [a] }) }];
}
const rep = caller('u1', 1, { permissions: ['lead.convert'] });
const LEAD1 = { ...LEAD, owner_name: 'u1', phone: '02-1', keyman_surname: 'Kim' };

describe('engine API: actions (F3-6 step 3)', () => {
  it('converts a lead: account, contact and opportunity created, the lead updated, all in one go', async () => {
    const { api } = await engineFixture(files());
    const lead = await api.create(rep, 'lead', LEAD1);
    const r = await api.action(rep, 'lead', lead.id, 'convert', { opportunity_name: 'PACS' });
    expect(r.values).toMatchObject({ status: 'CONVERTED', converted_account: r.created.account, converted_contact: r.created.contact, converted_opportunity: r.created.opportunity });
    expect((await api.get(rep, 'account', r.created.account!)).values).toMatchObject({ name: 'H1', phone: '02-1', owner_name: 'u1' });
    expect((await api.get(rep, 'contact', r.created.contact!)).values).toMatchObject({ account: r.created.account, surname: 'Kim' });
    expect((await api.get(rep, 'opportunity', r.created.opportunity!)).values).toMatchObject({ name: 'PACS', stage: 'DISCOVERY', source_lead: lead.id });
    expect((await api.history(rep, 'lead', lead.id)).changes.filter(c => c.field === 'status').map(c => c.to)).toEqual(['NEW', 'CONVERTED']);
    await expect(api.action(rep, 'lead', lead.id, 'convert', {})).rejects.toMatchObject({ status: 409, code: 'ACTION_CONDITION' });
  });

  it('uses an existing account instead of creating one', async () => {
    const { api } = await engineFixture(files());
    const acc = await api.create(rep, 'account', { name: 'Old' });
    const lead = await api.create(rep, 'lead', LEAD1);
    const r = await api.action(rep, 'lead', lead.id, 'convert', { existing_account: acc.id });
    expect(r.created.account).toBeNull();
    expect(r.values.converted_account).toBe(acc.id);
    expect((await api.list(rep, 'account', {})).items).toHaveLength(1);
  });

  it('writes nothing when a later step fails', async () => {
    const { api, db } = await engineFixture(files());
    const lead = await api.create(rep, 'lead', { ...LEAD1, hospital_name: 'x'.repeat(250) });
    await expect(api.action(rep, 'lead', lead.id, 'convert', {})).rejects.toMatchObject({ status: 400, code: 'INVALID_RECORD' });
    for (const t of (await db.tables()).filter(t => /^crm_obj_(account|contact|opportunity)$/.test(t))) expect((await db.one(`SELECT COUNT(*) AS n FROM "${t}"`))).toEqual({ n: 0 });
    expect((await api.get(rep, 'lead', lead.id)).values.status).toBe('NEW');
  });

  it('is refused without the permission, on a lead the actor cannot see, for unknown actions and bad inputs', async () => {
    const { api } = await engineFixture(files());
    const lead = await api.create(rep, 'lead', LEAD1);
    await expect(api.action(caller('u1'), 'lead', lead.id, 'convert', {})).rejects.toMatchObject({ status: 403, code: 'ACTION_DENIED' });
    await expect(api.action(caller('u2', 1, { permissions: ['lead.convert'] }), 'lead', lead.id, 'convert', {})).rejects.toMatchObject({ status: 404 });
    await expect(api.action(rep, 'lead', lead.id, 'explode', {})).rejects.toMatchObject({ status: 404, code: 'ACTION_NOT_FOUND' });
    await expect(api.action(rep, 'lead', lead.id, 'convert', { nope: 1 })).rejects.toMatchObject({ status: 400, code: 'INVALID_ACTION_INPUT' });
    await expect(api.action(rep, 'lead', lead.id, 'convert', { existing_account: '1; DROP' })).rejects.toMatchObject({ status: 400 });
  });

  it('with security settings, a token permission alone opens nothing: only a permission set can grant the action', async () => {
    const meta = leadWorkflowOff(readMetadata({ security: true })).map(f => (f.path !== 'metadata/security/permission-sets.json' ? f : { ...f, content: JSON.stringify({ items: JSON.parse(f.content).items.map((s: any) => ({ ...s, actions: {} })) }) }));
    const { api } = await engineFixture(files(CONVERT, meta));
    const manager = caller('u1', 1, { roles: ['BRANCH_MANAGER'], permissions: ['lead.convert'] });
    const lead = await api.create(manager, 'lead', LEAD1);
    await expect(api.action(manager, 'lead', lead.id, 'convert', {})).rejects.toMatchObject({ status: 403 });
  });

  it('with the repository security settings, a sales rep converts their own lead (F3-6 step 5)', async () => {
    const { api } = await engineFixture(leadWorkflowOff(readMetadata({ security: true })));
    const sales = caller('u1', 1, { roles: ['SALES_REP'] });
    const lead = await api.create(sales, 'lead', LEAD1);
    expect((await api.ui(sales, 'lead', 'en-US')).actions.map(a => a.key).sort()).toEqual(['convert', 'exclude', 'plan_activity', 'to_first_visit', 'to_keyman_meeting']);
    const r = await api.action(sales, 'lead', lead.id, 'convert', {});
    expect(r.values.status).toBe('CONVERTED');
    expect((await api.get(sales, 'opportunity', r.created.opportunity!)).values.owner_name).toBe('u1');
  });
});

describe('engine API: the lead conversion action of the repository settings (F3-6 step 4)', () => {
  it('converts a lead with its key person into account, contact and opportunity', async () => {
    const { api } = await engineFixture(leadWorkflowOff(readMetadata()));
    const lead = await api.create(rep, 'lead', { ...LEAD1, business_no: '123', keyman_mobile: '010-1', keyman_email: 'k@x' });
    const r = await api.action(rep, 'lead', lead.id, 'convert', {});
    expect((await api.get(rep, 'account', r.created.account!)).values).toMatchObject({ name: 'H1', business_no: '123' });
    expect((await api.get(rep, 'contact', r.created.contact!)).values).toMatchObject({ surname: 'Kim', mobile: '010-1', email: 'k@x' });
    expect((await api.get(rep, 'opportunity', r.created.opportunity!)).values).toMatchObject({ name: 'H1', source_lead: lead.id, stage: 'DISCOVERY' });
    expect((await api.ui(rep, 'lead', 'ko-KR')).actions.map(a => a.label)).toEqual(['전환']);
    expect((await api.ui(caller('u1'), 'lead', 'en-US')).actions).toEqual([]);
  });

  it('is not offered for an excluded lead', async () => {
    const { api } = await engineFixture(leadWorkflowOff(readMetadata()));
    const lead = await api.create(rep, 'lead', { ...LEAD1, status: 'CONTACT_EXCLUDED' });
    await expect(api.action(rep, 'lead', lead.id, 'convert', {})).rejects.toMatchObject({ status: 409 });
  });
});


describe('engine API: what an action may read and point at (F3-6 review)', () => {
  const run = (api: any, who: any, id: string, inputs: unknown) => api.action(who, 'lead', id, 'convert', inputs);

  it('refuses an existing account the actor cannot see: another user\'s, another team\'s, a missing id, another company\'s', async () => {
    const { api } = await engineFixture(leadWorkflowOff(readMetadata()));
    const me = caller('u1', 1, { permissions: ['lead.convert'], memberIds: ['u3'] });
    const lead = await api.create(me, 'lead', LEAD1);
    const others = await api.create(caller('u2'), 'account', { name: 'Not mine' });
    const otherTeam = await api.create(caller('u4'), 'account', { name: 'Other branch' });
    const elsewhere = await api.create(caller('u1', 2), 'account', { name: 'Other company' });
    for (const id of [others.id, otherTeam.id, '999', elsewhere.id]) {
      await expect(run(api, me, lead.id, { existing_account: id })).rejects.toMatchObject({ status: 400, code: 'INVALID_ACTION_INPUT' });
    }
    expect((await api.get(me, 'lead', lead.id)).values.status).toBe('NEW');
    const team = await api.create(caller('u3'), 'account', { name: 'Team account' });
    expect((await run(api, me, lead.id, { existing_account: team.id })).values.converted_account).toBe(team.id);
  });

  it('refuses a run that would copy a lead field the actor cannot read', async () => {
    const meta = leadWorkflowOff(readMetadata({ security: true })).map(f => {
      if (f.path !== 'metadata/security/permission-sets.json') return f;
      const doc = JSON.parse(f.content);
      for (const s of doc.items) s.fields.lead.keyman_surname = { read: false, edit: false };
      return { ...f, content: JSON.stringify(doc) };
    });
    const { api } = await engineFixture(meta);
    const sales = caller('u1', 1, { roles: ['SALES_REP'] });
    const lead = await api.create(sales, 'lead', { ...LEAD });
    await expect(run(api, sales, lead.id, {})).rejects.toMatchObject({ status: 403, code: 'ACTION_DENIED' });
  });

  it('an action whose feature is off is not offered and is refused', async () => {
    const meta = leadWorkflowOff(readMetadata()).map(f => (f.path === 'metadata/features.json' ? { ...f, content: JSON.stringify({ items: [...JSON.parse(f.content).items.filter((x: { key: string }) => !['lead_conversion', 'lead_workflow'].includes(x.key)), { key: 'lead_conversion', enabled: false }, { key: 'lead_workflow', enabled: true }] }) } : f));
    const { api } = await engineFixture(meta);
    const lead = await api.create(rep, 'lead', LEAD1);
    expect((await api.ui(rep, 'lead', 'en-US')).actions).toEqual([]);
    await expect(run(api, rep, lead.id, {})).rejects.toMatchObject({ status: 403, code: 'ACTION_DISABLED' });
  });
});

describe('engine API: a text input that fills a reference field is checked too (F3-6 review)', () => {
  it('refuses an id typed into a text input that points at an invisible record', async () => {
    const action = structuredClone(CONVERT) as any;
    action.inputs.push({ key: 'account_text', labelKey: 'lead.label', type: 'text', required: false, maxLength: 20 });
    action.steps[1].values.account = { from: 'input', input: 'account_text', otherwise: { from: 'step', step: 'account' } };
    const { api } = await engineFixture(files(action));
    const lead = await api.create(rep, 'lead', LEAD1);
    const hidden = await api.create(caller('u2'), 'account', { name: 'Hidden' });
    await expect(api.action(rep, 'lead', lead.id, 'convert', { account_text: hidden.id })).rejects.toMatchObject({ status: 400, code: 'INVALID_ACTION_INPUT' });
    expect((await api.list(rep, 'contact', {})).items).toEqual([]);
  });
});
