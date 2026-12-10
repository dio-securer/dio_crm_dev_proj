import { describe, expect, it } from 'vitest';
import { EDITOR_LINKS, editPathOf, menuLinks, workPathOf } from './admin-mode';

const work = [{ to: '/engine/lead' }, { to: '/accounts' }];

describe('admin view (F10-7)', () => {
  it('the menu: work links, or only the editors in admin mode; never the editors for someone who may not edit', () => {
    expect(menuLinks(work, EDITOR_LINKS, false, true)).toEqual(work);
    expect(menuLinks(work, EDITOR_LINKS, true, false)).toEqual(work);
    expect(menuLinks(work, EDITOR_LINKS, true, true).map(l => l.to)).toEqual(['/engine-admin/screens', '/engine-admin/workflow', '/engine-admin/rules', '/engine-admin/fields', '/engine-admin/codes', '/engine-admin/base-codes', '/engine-admin/menu', '/engine-admin/terms', '/engine-admin/versions']);
  });

  it('edit this screen: the detail screen editor of the engine object shown; nothing elsewhere', () => {
    expect(editPathOf('/engine/lead')).toBe('/engine-admin/screens/lead/detail');
    expect(editPathOf('/engine/lead/12')).toBe('/engine-admin/screens/lead/detail');
    // F12-5: the input screen of a new record opens the input screen editor.
    expect(editPathOf('/engine/lead/new')).toBe('/engine-admin/screens/lead/create');
    expect(editPathOf('/engine/lead/newer')).toBe('/engine-admin/screens/lead/detail');
    expect(editPathOf('/accounts')).toBeUndefined();
    expect(editPathOf('/engine/Bad-Key/1')).toBeUndefined();
  });

  it('back to the work screen: the list of the object an editor is open on', () => {
    expect(workPathOf('/engine-admin/screens/lead/detail')).toBe('/engine/lead');
    expect(workPathOf('/engine-admin/fields/account')).toBe('/engine/account');
    expect(workPathOf('/engine-admin/screens')).toBeUndefined();
    expect(workPathOf('/engine/lead')).toBeUndefined();
  });
});
