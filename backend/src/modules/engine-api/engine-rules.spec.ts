// Admin rules on the API (F7-2): the server refuses what a rule refuses, whatever the screen sent. Read-only is judged on
// the locked row before the change, required on the row after it; an ACTION rule turns the action off (not offered, 409).
import { LEAD, caller, engineFixture, readMetadata, editJson, leadWorkflowOff } from '../../../test/support/engine-fixture';

const RULES = 'metadata/objects/lead/rules.json';
const rep = caller('u1', 1, { permissions: ['lead.convert'] });
const LEAD1 = { ...LEAD, owner_name: 'u1', phone: '02-1', keyman_surname: 'Kim' };
const offWhenNoBusinessNo = (files: { path: string; content: string }[]) => editJson(files, RULES, (d: any) => {
  d.rules.push({ id: 'convert_needs_business_no', trigger: 'ACTION', condition: { op: 'isEmpty', field: 'business_no' }, effects: [{ target: 'convert', actionEnabled: false }], errorKey: 'lead.rule.converted_lock' });
});

describe('engine API: admin rules (F7-2)', () => {
  it('required: a key person mobile without a surname is refused on create and on update; with it, it passes', async () => {
    const { api } = await engineFixture();
    await expect(api.create(rep, 'lead', { ...LEAD, owner_name: 'u1', keyman_mobile: '010-1' }))
      .rejects.toMatchObject({ status: 400, code: 'RULE_REFUSED', errors: [{ code: 'RULE_REQUIRED', field: 'keyman_surname', rule: 'keyman_name' }] });
    const lead = await api.create(rep, 'lead', { ...LEAD, owner_name: 'u1' });
    await expect(api.update(rep, 'lead', lead.id, { keyman_mobile: '010-1' })).rejects.toMatchObject({ status: 400, code: 'RULE_REFUSED' });
    expect((await api.update(rep, 'lead', lead.id, { keyman_mobile: '010-1', keyman_surname: 'Kim' })).values).toMatchObject({ keyman_mobile: '010-1' });
    // Emptying the surname while the mobile stays is refused too (judged on the row after the change).
    await expect(api.update(rep, 'lead', lead.id, { keyman_surname: null })).rejects.toMatchObject({ code: 'RULE_REFUSED', errors: [{ field: 'keyman_surname' }] });
  });

  it('read-only: a converted lead keeps its basic details; other fields still change; the action itself fills its fields', async () => {
    const { api } = await engineFixture(leadWorkflowOff(readMetadata()));
    const lead = await api.create(rep, 'lead', LEAD1);
    const done = await api.action(rep, 'lead', lead.id, 'convert', {});
    expect(done.values).toMatchObject({ status: 'CONVERTED' });
    await expect(api.update(rep, 'lead', lead.id, { phone: '02-9' }))
      .rejects.toMatchObject({ status: 400, code: 'RULE_REFUSED', errors: [{ code: 'RULE_READ_ONLY', field: 'phone', rule: 'converted_lock' }] });
    await expect(api.update(rep, 'lead', lead.id, { hospital_name: 'H2', sido: 'S' })).rejects.toMatchObject({ errors: [{ field: 'hospital_name' }] });
    expect((await api.update(rep, 'lead', lead.id, { sido: 'Seoul' })).values).toMatchObject({ sido: 'Seoul', phone: '02-1' });
    // Sending the same value is no change, so it is not refused.
    expect((await api.update(rep, 'lead', lead.id, { phone: '02-1', sido: 'Busan' })).values).toMatchObject({ sido: 'Busan' });
  });

  it('an ACTION rule turns the action off: not offered (named in ruleOff) and refused with 409; once the condition fails it runs', async () => {
    const { api } = await engineFixture(offWhenNoBusinessNo(leadWorkflowOff(readMetadata())));
    const lead = await api.create(rep, 'lead', LEAD1);
    const avail = await api.available(rep, 'lead', lead.id);
    expect(avail.actions).not.toContain('convert');
    expect(avail.ruleOff).toEqual([{ action: 'convert', rules: ['convert_needs_business_no'] }]);
    await expect(api.action(rep, 'lead', lead.id, 'convert', {}))
      .rejects.toMatchObject({ status: 409, code: 'RULE_ACTION_OFF', errors: [{ code: 'RULE_ACTION_OFF', rule: 'convert_needs_business_no' }] });
    await api.update(rep, 'lead', lead.id, { business_no: '123' });
    expect((await api.available(rep, 'lead', lead.id)).ruleOff).toEqual([]);
    expect((await api.action(rep, 'lead', lead.id, 'convert', {})).values).toMatchObject({ status: 'CONVERTED' });
  });

  it('the screen model carries the rules with their messages', async () => {
    const { api } = await engineFixture();
    const ui: any = await api.ui(rep, 'lead', 'en-US');
    expect(ui.rules.map((r: any) => r.id)).toEqual(['converted_lock', 'keyman_name']);
    expect(ui.rules[1]).toMatchObject({ trigger: 'DISPLAY', effects: [{ target: 'keyman_surname', effect: 'required' }] });
  });
});
