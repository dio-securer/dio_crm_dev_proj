// F12-2: my menu from the published settings (company, roles, locale), and an object the menu turns off for a company is
// closed there in the record API too (hiding alone is not access control). SQLite fake, synthetic companies -1 and -2.
import type { JwtPayload } from '../../security/security';
import { LEAD, editJson, engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { callerOf } from './actor';
import { myMenu } from './engine-menu';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const koMenu: Record<string, string> = JSON.parse(readFileSync(join(__dirname, '../../../../metadata/terms/ko-KR/menu.json'), 'utf8'));

const token = (publicId: string, roles: string[], companyId = -1, permissions: string[] = []): JwtPayload =>
  ({ sub: 1, publicId, loginId: publicId, name: publicId, companyId, companyCode: `TEST${-companyId}`, roles, permissions, scope: 'SELF' });
const ids = (items: { id: string; children: unknown[] }[]): string[] => items.flatMap(i => [i.id, ...ids(i.children as never)]);

describe('my menu and the company switch of an object', () => {
  it('a salesperson gets the engine objects with readable names per locale; a role no profile names gets none of them', async () => {
    const { api } = await engineFixture(readMetadata({ security: true }));
    const ko = await myMenu(api, callerOf(token('v-sales-gangnam-1', ['SALES_REP'])), 'ko-KR');
    expect(ids(ko.menu!.tree)).toEqual(expect.arrayContaining(['lead', 'account', 'contact', 'activity', 'opportunity']));
    expect(ko.menu!.tree[0]).toMatchObject({ id: 'home', label: koMenu['menu.home'], to: '/engine/home' });
    expect(ko.menu!.tree[1].children[0]).toMatchObject({ id: 'lead', label: koMenu['menu.lead'], to: '/engine/lead' });
    expect(ko.menu!.mobile.map(i => i.id)).toEqual(['lead', 'account', 'activity', 'opportunity', 'order']);
    const en = await myMenu(api, callerOf(token('v-sales-gangnam-1', ['SALES_REP'])), 'en-US');
    expect(en.menu!.tree[1].children[0].label).toBe('Leads');
    const guest = await myMenu(api, callerOf(token('nobody', ['GUEST'])), 'ko-KR');
    expect(ids(guest.menu!.tree)).not.toContain('lead');
    await expect(myMenu(api, callerOf(token('x', ['SALES_REP'])), 'fr-FR')).rejects.toMatchObject({ status: 400, code: 'BAD_LOCALE' });
  });

  it('settings without a menu answer menu null', async () => {
    const { api } = await engineFixture(readMetadata({ security: true }).filter(f => !f.path.endsWith('/menu.json') && f.path !== 'metadata/menu.json'));
    expect((await myMenu(api, callerOf(token('x', ['SALES_REP'])), 'ko-KR')).menu).toBeNull();
  });

  it('a lead menu only for company -2 closes leads in company -1 (list, create, screen settings), not in -2', async () => {
    const files = editJson(readMetadata({ security: true }), 'metadata/menu.json', doc => { doc.nodes.find((n: { id: string }) => n.id === 'lead').companyCodes = ['TEST2']; });
    const { api } = await engineFixture(files);
    const one = callerOf(token('v-sales-gangnam-1', ['SALES_REP'], -1)), two = callerOf(token('v-sales-gangnam-1', ['SALES_REP'], -2));
    await expect(api.list(one, 'lead', {})).rejects.toMatchObject({ status: 403, code: 'OBJECT_ACCESS_DENIED' });
    await expect(api.create(one, 'lead', LEAD)).rejects.toMatchObject({ status: 403, code: 'OBJECT_ACCESS_DENIED' });
    await expect(api.ui(one, 'lead', 'ko-KR')).rejects.toMatchObject({ status: 403 });
    expect(ids((await myMenu(api, one, 'ko-KR')).menu!.tree)).not.toContain('lead');
    await api.create(two, 'lead', LEAD);
    expect((await api.list(two, 'lead', {})).items).toHaveLength(1);
    expect(ids((await myMenu(api, two, 'ko-KR')).menu!.tree)).toContain('lead');
    // Accounts are named by the menu for every company: open in both.
    expect((await api.list(one, 'account', {})).items).toEqual([]);
  });
});
