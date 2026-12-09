// F12-3: the menu editor's model (tree order, change list of only what changed, new nodes, problems) and its first draw.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from '../../i18n/locales/en-US/common.json';
import { MenuEditor } from './MenuEditor';
import { companiesOf, draftOf, menuChangesOf, menuProblemsOf, treeOrder } from './menu-model';
import type { MenuIndex, MenuNodeModel } from './menu-model';

const L = (ko: string, en_: string) => ({ 'ko-KR': ko, 'en-US': en_ });
const nodes: MenuNodeModel[] = [
  { id: 'sales', parentId: null, labelKey: 'menu.sales', order: 10, active: true, labels: L('KO sales', 'Sales') },
  { id: 'lead', parentId: 'sales', labelKey: 'menu.lead', order: 10, active: true, labels: L('KO leads', 'Leads'), object: 'lead', mobile: 1 },
  { id: 'contact', parentId: 'sales', labelKey: 'menu.contact', order: 5, active: true, labels: L('KO contacts', 'Contacts'), object: 'contact', companyCodes: ['TEST1'] },
  { id: 'orders', parentId: null, labelKey: 'menu.orders', order: 20, active: true, labels: L('KO orders', 'Orders'), route: '/orders', mobile: 2 },
];
const index: MenuIndex = { nodes, objects: [{ key: 'lead', label: L('KO', 'Lead') }], roles: ['SALES_REP'], icons: ['lead'], mobileSlots: 5, locales: ['ko-KR', 'en-US'], publishedVersionId: 4, canPublish: true };

describe('menu editor (F12-3)', () => {
  beforeAll(async () => { await i18n.use(initReactI18next).init({ resources: { 'en-US': { translation: en } }, lng: 'en-US', interpolation: { escapeValue: false } }); });

  it('tree order: parents first, then by order', () => {
    expect(treeOrder(nodes).map(x => `${x.node.id}:${x.depth}`)).toEqual(['sales:1', 'contact:2', 'lead:2', 'orders:1']);
  });

  it('no change gives no list; each change sends only what changed; a new node is an add', () => {
    const draft = draftOf(nodes);
    expect(menuChangesOf(nodes, draft)).toEqual([]);
    draft[1] = { ...draft[1], labels: L('KO leads', 'All leads'), mobile: undefined };
    draft[2] = { ...draft[2], companies: 'TEST1, DIO, TEST1' };
    draft[3] = { ...draft[3], active: false };
    draft.push({ id: 'field', parentId: 'sales', labelKey: 'menu.field', order: 100, active: true, labels: L('KO field', 'Field'), companies: '', added: true, route: '/field' });
    expect(menuChangesOf(nodes, draft)).toEqual([
      { op: 'set', id: 'lead', labels: L('KO leads', 'All leads'), mobile: null },
      { op: 'set', id: 'contact', companyCodes: ['DIO', 'TEST1'] },
      { op: 'set', id: 'orders', active: false },
      { op: 'add', id: 'field', parentId: 'sales', order: 100, labels: L('KO field', 'Field'), route: '/field' },
    ]);
  });

  it('problems: a missing name, two items in one slot, a wrong company list, a bad new name', () => {
    const draft = draftOf(nodes);
    draft[0].labels = L('', 'Sales');
    draft[3].mobile = 1;
    draft[2].companies = 'bad!';
    draft.push({ ...draft[1], id: 'Bad', added: true, mobile: undefined });
    expect(menuProblemsOf(draft).sort()).toEqual(['companies', 'id', 'label', 'mobile']);
    expect(companiesOf(' PT,  DIO PT ')).toEqual(['DIO', 'PT']);
    expect(companiesOf('')).toEqual([]);
  });

  it('draws the tree table with the controls and the role preview', () => {
    const html = renderToStaticMarkup(<MenuEditor model={index} reload={() => undefined} preview={async () => ({ role: 'x', companyCode: 'TEST1', objects: [] })}
      actions={{ stage: async () => ({ ok: true, id: 1 }), publish: async () => ({ id: 1 }), rollback: async () => ({ id: 1 }), files: async () => [] }} />);
    expect(html).toContain('data-menu-node="contact" data-depth="2"');
    expect(html).toMatch(/aria-label="contact Companies"[^>]*value="TEST1"/);
    expect(html).toContain('data-menu-preview');
    expect(html).toContain('data-menu-new');
  });
});
