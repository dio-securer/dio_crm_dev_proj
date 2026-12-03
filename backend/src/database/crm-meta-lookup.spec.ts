// F12: the lookup tables of the published menu and dictionary: only crm_meta_* tables, values as one JSON parameter,
// emptied when nothing is published.
import { MENU_LOOKUP_DDL, MENU_LOOKUP_FILL, TERM_LOOKUP_DDL, TERM_LOOKUP_FILL, lookupRows, syncPublishedLookups } from './crm-meta-lookup';

const files = [
  { path: 'metadata/menu.json', content: JSON.stringify({ nodes: [
    { id: 'sales', parentId: null, labelKey: 'menu.sales' },
    { id: 'lead', parentId: 'sales', labelKey: 'menu.lead', order: 10, object: 'lead', mobile: 1, companyIds: [-1, 7] },
  ] }) },
  { path: 'metadata/terms/en-US/menu.json', content: JSON.stringify({ 'menu.sales': 'Sales', 'menu.lead': 'Leads' }) },
];

describe('menu and dictionary lookup tables (F12)', () => {
  it('creates only crm_meta_menu and crm_meta_term, when missing', () => {
    expect(MENU_LOOKUP_DDL.startsWith("IF OBJECT_ID(N'dbo.crm_meta_menu', N'U') IS NULL\nCREATE TABLE dbo.crm_meta_menu ")).toBe(true);
    expect(TERM_LOOKUP_DDL.startsWith("IF OBJECT_ID(N'dbo.crm_meta_term', N'U') IS NULL\nCREATE TABLE dbo.crm_meta_term ")).toBe(true);
    for (const s of [MENU_LOOKUP_FILL, TERM_LOOKUP_FILL]) expect(s).toContain('OPENJSON(@rows)');
  });

  it('reads the menu nodes and translations of a version', () => {
    const { menu, terms } = lookupRows(files);
    expect(menu).toEqual([
      expect.objectContaining({ menu_id: 'sales', parent_id: null, sort_order: 0, object_key: null, company_ids: null, is_active: true }),
      expect.objectContaining({ menu_id: 'lead', parent_id: 'sales', object_key: 'lead', mobile_slot: 1, company_ids: '-1,7' }),
    ]);
    expect(terms).toEqual(expect.arrayContaining([{ term_key: 'menu.lead', locale: 'en-US', term_text: 'Leads' }]));
  });

  it('empties both tables, then fills them with the published version; nothing published leaves them empty', async () => {
    const log: { text: string; params?: Record<string, unknown> }[] = [];
    const query = async (text: string, params?: Record<string, unknown>) => { log.push({ text, params }); return { recordset: [] }; };
    await syncPublishedLookups(query, 5, files);
    expect(log.map(l => l.text.split(/\s/).slice(0, 3).join(' '))).toEqual(["IF OBJECT_ID(N'dbo.crm_meta_menu', N'U')", "IF OBJECT_ID(N'dbo.crm_meta_term', N'U')", 'DELETE FROM dbo.crm_meta_menu', 'DELETE FROM dbo.crm_meta_term', 'INSERT INTO dbo.crm_meta_menu', 'INSERT INTO dbo.crm_meta_term']);
    expect(log[4].params).toMatchObject({ versionId: 5 });
    log.length = 0;
    await syncPublishedLookups(query, undefined, undefined);
    expect(log.map(l => l.text)).not.toContain(MENU_LOOKUP_FILL);
    expect(log.filter(l => l.text.startsWith('DELETE'))).toHaveLength(2);
  });
});
