// Planning an activity from a lead (F11-3, docs F11-설계 §F11-3), through the engine API: the action makes a visit activity
// tied to the lead (and to the converted account, once there is one), owned by the one who ran it; it is offered on every
// lead but an excluded one; the lead's related activities come in the order of the activity's `related` view (latest planned
// first). SQLite fake, security settings, the lead approval off. SYNTHETIC.
import { caller, engineFixture, leadApprovalOff, readMetadata } from '../../../test/support/engine-fixture';

const rep = caller('u1', 1, { roles: ['SALES_REP'] });
const setup = async () => engineFixture(leadApprovalOff(readMetadata({ security: true })));

describe('engine API: plan an activity from a lead (F11-3)', () => {
  it('makes a visit activity of the lead, owned by the caller; the lead is not changed', async () => {
    const { api } = await setup();
    const lead = await api.create(rep, 'lead', { hospital_name: 'H', status: 'NEW' });
    const r = await api.action(rep, 'lead', lead.id, 'plan_activity', { subject: 'First visit', activity_date: '2026-12-10', planned_at: '2026-12-10T01:30:00.000Z', visit_purpose: null });
    const id = r.created.activity!;
    expect((await api.get(rep, 'activity', id)).values).toMatchObject({ lead: lead.id, account: null, activity_type: 'VISIT', subject: 'First visit', activity_date: '2026-12-10', planned_at: '2026-12-10T01:30:00.000Z', owner_name: 'u1' });
    expect((await api.get(rep, 'lead', lead.id)).values.status).toBe('NEW');
    await expect(api.action(rep, 'lead', lead.id, 'plan_activity', { subject: '', activity_date: '2026-12-10' })).rejects.toMatchObject({ status: 400 });
    await expect(api.action(rep, 'lead', lead.id, 'plan_activity', { subject: 'x' })).rejects.toMatchObject({ status: 400 });
  });

  it('ties the activity to the converted account; an excluded lead offers no planning', async () => {
    const { api } = await setup();
    const lead = await api.create(rep, 'lead', { hospital_name: 'H', status: 'NEW', keyman_surname: 'Kim' });
    for (const step of ['to_first_visit', 'to_keyman_meeting']) await api.action(rep, 'lead', lead.id, step, {});
    const converted = await api.action(rep, 'lead', lead.id, 'convert', { skip_opportunity: true });
    const r = await api.action(rep, 'lead', lead.id, 'plan_activity', { subject: 'After', activity_date: '2026-12-11' });
    expect((await api.get(rep, 'activity', r.created.activity!)).values.account).toBe(converted.values.converted_account);
    expect((await api.available(rep, 'lead', lead.id)).actions).toContain('plan_activity');
    const other = await api.create(rep, 'lead', { hospital_name: 'X', status: 'NEW' });
    await api.action(rep, 'lead', other.id, 'exclude', { reason: 'OTHER' });
    expect((await api.available(rep, 'lead', other.id)).actions).not.toContain('plan_activity');
  });

  it('lists the lead\'s activities latest planned first through the related view', async () => {
    const { api } = await setup();
    const lead = await api.create(rep, 'lead', { hospital_name: 'H', status: 'NEW' });
    for (const [subject, at] of [['early', '2026-12-01T01:00:00.000Z'], ['late', '2026-12-20T01:00:00.000Z'], ['mid', '2026-12-10T01:00:00.000Z']])
      await api.action(rep, 'lead', lead.id, 'plan_activity', { subject, activity_date: at.slice(0, 10), planned_at: at });
    const page = await api.list(rep, 'activity', { view: 'related', 'ref.lead': lead.id });
    expect(page.items.map(i => i.values.subject)).toEqual(['late', 'mid', 'early']);
    expect((await api.ui(rep, 'lead', 'en-US')).related.find(x => x.object === 'activity')).toMatchObject({ view: 'related' });
  });
});
