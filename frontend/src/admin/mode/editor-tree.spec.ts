// F12-5: the admin menu tree: Screens opens to the objects and their input and detail screens; the menu's older screens are
// listed as not moved yet (shown, not opened); the title's trail follows the open page.
import { describe, expect, it } from 'vitest';
import { EDITOR_LINKS } from './admin-mode';
import { editorTree } from './editor-tree';
import { navLeaves, navTrail } from '../../ui/NavTree';

const t = (key: string, o?: Record<string, unknown>) => (o?.defaultValue as string | undefined) ?? key;
const index = { objects: [{ object: 'lead', label: 'Lead', screens: ['create', 'detail'], workflow: true }, { object: 'contact', label: 'Contact', screens: ['detail'], workflow: false }] };

describe('admin menu tree (F12-5)', () => {
  it('Screens holds each object with its screens, and the screens not moved yet, which are not opened', () => {
    const tree = editorTree(EDITOR_LINKS, index, [{ id: 'contract', label: 'Contracts' }], t);
    const screens = tree.find(l => l.to === '/engine-admin/screens')!;
    expect(screens.children!.map(c => c.id)).toEqual(['screens-lead', 'screens-contact', 'screens-not-moved']);
    expect(screens.children![0].children!.map(c => c.to)).toEqual(['/engine-admin/screens/lead/create', '/engine-admin/screens/lead/detail']);
    expect(screens.children![0].children![0]).toMatchObject({ labelKey: 'adminTree.screen_create', label: 'create' });
    const later = screens.children![2].children![0];
    expect(later).toMatchObject({ label: 'Contracts', disabled: true });
    expect(tree.filter(l => l.to !== '/engine-admin/screens')).toEqual(EDITOR_LINKS.filter(l => l.to !== '/engine-admin/screens'));
  });

  it('without the index the editor links stay as they are', () => {
    expect(editorTree(EDITOR_LINKS, undefined, [], t)).toBe(EDITOR_LINKS);
  });

  it('the trail of an editor page: Screens, the object, the screen', () => {
    const tree = editorTree(EDITOR_LINKS, index, [], t);
    expect(navTrail(tree, '/engine-admin/screens/lead/detail').map(i => i.id ?? i.to)).toEqual(['screens', 'screens-lead', 'screens-lead-detail']);
    expect(navTrail(tree, '/engine-admin/codes').map(i => i.to)).toEqual(['/engine-admin/codes']);
    expect(navLeaves(tree).some(l => l.to === '/engine-admin/screens/contact/detail')).toBe(true);
  });
});
