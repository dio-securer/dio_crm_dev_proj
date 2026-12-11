// F13-304: a field with commonCode offers the caller's company codes on the screen and accepts only an active one.
import { LEAD, NOW, caller, editJson, engineFixture, leadWorkflowOff, readMetadata } from '../../../test/support/engine-fixture';
import { SqlObjectRecords } from '../../database/crm-obj-store';
import type { CommonCodeSource } from '../../database/crm-common-code-field';
import { EngineApiError, EngineRecords } from './engine-records';
import { PublishedModels } from './published-model';

const files = () => editJson(leadWorkflowOff(readMetadata()), 'metadata/objects/lead/fields.json', doc => {
  doc.fields.push({ aliases: [], key: 'pay_method', labelKey: 'lead.label', required: false, system: false, type: 'enum', commonCode: 'BC527' });
});
const asked: string[] = [];
const codes: CommonCodeSource = {
  codes: async (company, mains) => {
    asked.push(company);
    return new Map(mains.map(m => [m, m === 'BC527' && company === caller('u1').companyCode
      ? [{ code: 'BC527310', names: { 'ko-KR': 'K', 'en-US': 'Cash' }, active: true, order: 1 }, { code: 'BC527390', names: { 'ko-KR': 'O', 'en-US': 'Old' }, active: false, order: 2 }] : []]));
  },
};

describe('engine API: common code fields', () => {
  it('offers the company codes and checks a write against them', async () => {
    const { db, ports } = await engineFixture(files());
    const api = new EngineRecords(new PublishedModels(ports), new SqlObjectRecords(db), () => NOW, undefined, undefined, codes);
    const ui = await api.ui(caller('u1'), 'lead', 'en-US');
    expect(ui.fields.find(f => f.key === 'pay_method')?.options).toEqual([{ code: 'BC527310', label: 'Cash' }]);
    expect((await api.create(caller('u1'), 'lead', { ...LEAD, pay_method: 'BC527310' })).values.pay_method).toBe('BC527310');
    const e = await api.create(caller('u1'), 'lead', { ...LEAD, pay_method: 'BC527390' }).catch(x => x);
    expect(e).toBeInstanceOf(EngineApiError);
    expect(e.code).toBe('INVALID_RECORD');
    expect(asked.every(c => c === caller('u1').companyCode)).toBe(true);
  });

  it('offers nothing in another company', async () => {
    const { db, ports } = await engineFixture(files());
    const api = new EngineRecords(new PublishedModels(ports), new SqlObjectRecords(db), () => NOW, undefined, undefined, codes);
    expect((await api.ui(caller('u1', 2), 'lead', 'en-US')).fields.find(f => f.key === 'pay_method')?.options).toEqual([]);
  });
});
