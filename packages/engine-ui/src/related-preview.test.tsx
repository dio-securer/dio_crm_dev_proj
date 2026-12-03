// F11-3: a related list with its own view follows that view's columns; the narrow-screen summary previews its first rows as
// cards and offers shortcuts (an action that adds a record there) that also open the related view.
import { describe, expect, it } from 'vitest';
import { DetailView } from './DetailView';
import { RelatedList } from './RelatedList';
import { PREVIEW_LIMIT, RelatedPreview } from './RelatedPreview';
import type { EngineUiModel } from './types';
import { CONTACT, uiModel } from './testing/fixtures';
import { all, html } from './testing/render';

const account = uiModel('account'), base = uiModel('contact');
const contact: EngineUiModel = { ...base, listViews: [...base.listViews, { key: 'related', label: 'Related', columns: ['grade', 'name'], sort: [], pageSize: 25 }] };
const related = { ...account.related.find(r => r.object === 'contact')!, view: 'related' };
const rows = [1, 2, 3, 4].map(i => ({ ...CONTACT, id: String(i) }));
const noop = () => undefined;

describe('related lists with their own view (F11-3)', () => {
  it('the list uses the view\'s columns', () => {
    const markup = html(<RelatedList related={related} model={contact} rows={rows} navigate={noop} />);
    expect(all(markup, /<th[^>]*>([^<]*)<\/th>/g)).toEqual(['EN grade', 'EN name']);
  });

  it('the preview shows at most three rows as cards, or says there are none', () => {
    const markup = html(<RelatedPreview related={related} model={contact} rows={rows} navigate={noop} />);
    expect(all(markup, /data-card-id="(\d+)"/g)).toEqual(['1', '2', '3'].slice(0, PREVIEW_LIMIT));
    expect(html(<RelatedPreview related={related} model={contact} rows={[]} navigate={noop} />)).toContain('No related records.');
  });

  it('the detail summary carries the preview and the shortcuts', () => {
    const markup = html(<DetailView model={base} record={CONTACT} navigate={noop} preview={{ title: 'Recent', body: <p data-x>cards</p> }} quick={[{ key: 'plan', label: 'Plan a visit', onClick: noop }]} />);
    expect(markup).toContain('data-preview');
    expect(markup).toContain('<h3>Recent</h3>');
    expect(markup).toContain('data-x');
    expect(markup).toMatch(/data-quick="plan"[^>]*>.*Plan a visit<\/button>/);
    const plain = html(<DetailView model={base} record={CONTACT} navigate={noop} />);
    expect(plain).not.toContain('data-preview');
    expect(plain).not.toContain('data-quick');
  });
});
