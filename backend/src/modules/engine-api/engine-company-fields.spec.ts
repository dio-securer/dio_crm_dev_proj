// F13-4: the domestic-only fields of the repository settings (HIRA, institution codes, Korean administrative areas) are
// used by the head office (company code 01) only. Another company's screen model leaves them out; the head office keeps them; a lead
// is created the same way in both, and the API still takes and returns stored values (it is not a security limit).
import { LEAD, caller, engineFixture } from '../../../test/support/engine-fixture';

const HQ = caller('u1');
const ABROAD = caller('u2', 2);
const DOMESTIC = {
  account: ['exclude_from_hira_sync', 'institution_code', 'encrypted_institution_code', 'hira_account_type', 'dental_clinic_type_code', 'sido', 'sigungu', 'sido_code', 'sigungu_code', 'eup_myeon_dong', 'beopjeongdong_code'],
  lead: ['hira_sync_exclude_yn', 'sido', 'sigungu', 'eupmyeondong', 'encrypted_institution_code', 'hira_sggu_code', 'hira_check', 'hira_assign'],
};

describe('engine API: domestic-only fields by company (F13-4)', () => {
  it.each(Object.entries(DOMESTIC))('%s: the head office sees the domestic fields, another company does not', async (object, keys) => {
    const { api } = await engineFixture();
    const shown = async (who: typeof HQ) => {
      const ui = await api.ui(who, object, 'en-US');
      const onScreens = new Set(ui.screens.flatMap(s => s.fields.map(f => f.key)));
      const inLists = new Set(ui.listViews.flatMap(v => v.columns));
      return { fields: new Set(ui.fields.map(f => f.key)), onScreens, inLists };
    };
    const hq = await shown(HQ), abroad = await shown(ABROAD);
    for (const k of keys) {
      expect(hq.fields.has(k)).toBe(true);
      expect([abroad.fields.has(k), abroad.onScreens.has(k), abroad.inLists.has(k)]).toEqual([false, false, false]);
    }
    // Everything else is the same.
    expect([...hq.fields].filter(k => !keys.includes(k))).toEqual([...abroad.fields]);
  });

  it('a lead is created the same way in both companies; stored values stay', async () => {
    const { api } = await engineFixture();
    const hq = await api.create(HQ, 'lead', { ...LEAD, owner_name: 'u1', sido: null });
    const abroad = await api.create(ABROAD, 'lead', { ...LEAD, owner_name: 'u2' });
    expect(hq.values.hospital_name).toBe('H1');
    expect(abroad.values.hospital_name).toBe('H1');
    expect(abroad.values.sido).toBeNull();
  });
});
