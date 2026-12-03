// The lead workflow of the repository settings (F4-3): metadata/objects/lead/workflow.json mirrors the old lead status
// rules (customer.rules.ts canTransitionLead) and runs through the engine. Synthetic: SQLite fake, no SQL Server.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { canTransitionLead, LeadStatus } from '../customer/customer.rules';
import { LEAD, caller, engineFixture, leadApprovalOff, readMetadata } from '../../../test/support/engine-fixture';

const workflow = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../metadata/objects/lead/workflow.json'), 'utf8'));
const STATES: LeadStatus[] = ['NEW', 'FIRST_VISIT', 'KEYMAN_MEETING', 'CONTACT_EXCLUDED', 'CONVERTED'];
const REVERT = 'lead.status.revert';
const edge = (from: string, to: string) => `${from}->${to}`;
const engine = new Map<string, string>(workflow.transitions.map((t: any) => [edge(t.from, t.to), t.actionKey]));
const revertAction = (key: string) => key.startsWith('revert_');

/**
 * Moves the old rules allow only with LEAD.STATUS.REVERSE and a reason, but that the engine does not offer: a jump
 * forward over a state, and any move into CONVERTED or CONTACT_EXCLUDED other than the forward ones (conversion creates
 * records and exclusion has its own action). Listed so the difference is a decision, not an accident.
 */
const KNOWN_DIFFERENCES = [
  'NEW->KEYMAN_MEETING', 'NEW->CONVERTED', 'FIRST_VISIT->CONVERTED', 'CONTACT_EXCLUDED->CONVERTED',
].sort();

describe('lead workflow settings against the old canTransitionLead (F4-3)', () => {
  it('has the old states and starts at NEW', () => {
    expect(workflow.enabled).toBe(true);
    expect(workflow.startState).toBe('NEW');
    expect([...workflow.states].sort()).toEqual([...STATES].sort());
  });

  it('every forward move of the old rules is an engine transition without the revert permission', () => {
    for (const from of STATES) for (const to of STATES) {
      if (from === to) continue;
      const old = canTransitionLead(from, to, []);
      if (old.allowed) expect([edge(from, to), revertAction(engine.get(edge(from, to)) ?? 'missing')]).toEqual([edge(from, to), false]);
    }
  });

  it('every engine transition is allowed by the old rules; revert transitions need LEAD.STATUS.REVERSE and a reason there', () => {
    for (const [e, action] of engine) {
      const [from, to] = e.split('->') as [LeadStatus, LeadStatus];
      if (revertAction(action)) {
        expect([e, canTransitionLead(from, to, []).allowed]).toEqual([e, false]);
        expect([e, canTransitionLead(from, to, ['LEAD.STATUS.REVERSE']).allowed]).toEqual([e, false]);
        expect([e, canTransitionLead(from, to, ['LEAD.STATUS.REVERSE'], 'why').allowed]).toEqual([e, true]);
      } else expect([e, canTransitionLead(from, to, []).allowed]).toEqual([e, true]);
    }
  });

  it('the only old reverse moves the engine leaves out are the known differences; nothing leaves CONVERTED', () => {
    const missing: string[] = [];
    for (const from of STATES) for (const to of STATES) {
      if (from !== to && canTransitionLead(from, to, ['LEAD.STATUS.REVERSE'], 'why').allowed && !engine.has(edge(from, to))) missing.push(edge(from, to));
    }
    expect(missing.sort()).toEqual(KNOWN_DIFFERENCES);
    expect([...engine.keys()].filter(e => e.startsWith('CONVERTED->'))).toEqual([]);
  });
});

describe('lead workflow through the engine with the repository security settings (F4-3)', () => {
  const sales = caller('u1', 1, { roles: ['SALES_REP'] });
  const manager = caller('u1', 1, { roles: ['BRANCH_MANAGER'] });

  it('a sales rep moves forward and excludes with a reason, cannot revert; a manager reverts with a reason', async () => {
    const { api } = await engineFixture(leadApprovalOff(readMetadata({ security: true })));
    const lead = await api.create(sales, 'lead', { hospital_name: 'H1', keyman_surname: 'Kim' });
    expect(lead.values.status).toBe('NEW');
    await expect(api.update(sales, 'lead', lead.id, { status: 'KEYMAN_MEETING' })).rejects.toMatchObject({ status: 400, code: 'STATE_CHANGE_NEEDS_ACTION' });
    expect((await api.action(sales, 'lead', lead.id, 'to_first_visit', {})).values.status).toBe('FIRST_VISIT');
    await expect(api.action(sales, 'lead', lead.id, 'revert_to_new', { reason: 'mistake' })).rejects.toMatchObject({ status: 403, code: 'ACTION_DENIED' });
    await expect(api.action(manager, 'lead', lead.id, 'revert_to_new', {})).rejects.toMatchObject({ status: 400, code: 'INVALID_ACTION_INPUT' });
    await expect(api.action(manager, 'lead', lead.id, 'revert_to_new', { reason: '   ' })).rejects.toMatchObject({ status: 400, code: 'INVALID_ACTION_INPUT', errors: [{ code: 'REQUIRED', field: 'reason' }] });
    expect((await api.get(manager, 'lead', lead.id)).values.status).toBe('FIRST_VISIT');
    expect((await api.action(manager, 'lead', lead.id, 'revert_to_new', { reason: 'mistake' })).values).toMatchObject({ status: 'NEW', status_change_reason: 'mistake' });
    await expect(api.action(sales, 'lead', lead.id, 'exclude', {})).rejects.toMatchObject({ status: 400, code: 'INVALID_ACTION_INPUT' });
    await expect(api.action(sales, 'lead', lead.id, 'exclude', { reason: ' \t ' })).rejects.toMatchObject({ status: 400, code: 'INVALID_ACTION_INPUT', errors: [{ code: 'REQUIRED', field: 'reason' }] });
    expect((await api.get(sales, 'lead', lead.id)).values.status).toBe('NEW');
    expect((await api.action(sales, 'lead', lead.id, 'exclude', { reason: 'closed' })).values).toMatchObject({ status: 'CONTACT_EXCLUDED', exclusion_reason: 'closed' });
    expect((await api.action(manager, 'lead', lead.id, 'revert_to_keyman_meeting', { reason: 'reopened' })).values.status).toBe('KEYMAN_MEETING');
  });

  it('convert runs only from KEYMAN_MEETING while the workflow is on (a change from F3: it used to run from any open state)', async () => {
    const { api } = await engineFixture(leadApprovalOff(readMetadata({ security: true })));
    const lead = await api.create(sales, 'lead', { ...LEAD, keyman_surname: 'Kim' });
    await expect(api.action(sales, 'lead', lead.id, 'convert', {})).rejects.toMatchObject({ status: 400, code: 'TRANSITION_NOT_ALLOWED' });
    await api.action(sales, 'lead', lead.id, 'to_first_visit', {});
    await api.action(sales, 'lead', lead.id, 'to_keyman_meeting', {});
    expect((await api.action(sales, 'lead', lead.id, 'convert', {})).values.status).toBe('CONVERTED');
    for (const key of ['revert_to_new', 'exclude', 'to_first_visit']) {
      await expect(api.action(manager, 'lead', lead.id, key, key === 'to_first_visit' ? {} : { reason: 'x' })).rejects.toMatchObject({ status: 409, code: 'ACTION_CONDITION' });
    }
  });
});

describe('actions available in the current state (F4-4)', () => {
  const sales = caller('u1', 1, { roles: ['SALES_REP'] });
  const manager = caller('u1', 1, { roles: ['BRANCH_MANAGER'] });
  const keys = async (api: any, who: any, id: string) => (await api.available(who, 'lead', id)).actions.sort();

  it('lists only what the actor may run from the record\'s state, and follows the state', async () => {
    const { api } = await engineFixture(leadApprovalOff(readMetadata({ security: true })));
    const lead = await api.create(sales, 'lead', { ...LEAD, keyman_surname: 'Kim' });
    expect(await keys(api, sales, lead.id)).toEqual(['exclude', 'plan_activity', 'to_first_visit']);
    expect(await keys(api, manager, lead.id)).toEqual(['exclude', 'plan_activity', 'to_first_visit']);
    await api.action(sales, 'lead', lead.id, 'to_first_visit', {});
    expect(await keys(api, sales, lead.id)).toEqual(['exclude', 'plan_activity', 'to_keyman_meeting']);
    expect(await keys(api, manager, lead.id)).toEqual(['exclude', 'plan_activity', 'revert_to_new', 'to_keyman_meeting']);
    await api.action(sales, 'lead', lead.id, 'to_keyman_meeting', {});
    expect(await keys(api, sales, lead.id)).toEqual(['convert', 'exclude', 'plan_activity']);
    await api.action(sales, 'lead', lead.id, 'convert', {});
    expect(await keys(api, manager, lead.id)).toEqual(['plan_activity']);
  });

  it('a record the actor cannot see, or a missing one, is 404', async () => {
    const { api } = await engineFixture(leadApprovalOff(readMetadata({ security: true })));
    const lead = await api.create(sales, 'lead', { ...LEAD });
    await expect(api.available(caller('u2', 1, { roles: ['SALES_REP'] }), 'lead', lead.id)).rejects.toMatchObject({ status: 404 });
    await expect(api.available(sales, 'lead', '999')).rejects.toMatchObject({ status: 404 });
  });
});
