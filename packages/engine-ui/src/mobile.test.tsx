// The narrow-screen layout (F10-9): what a card and the detail's header and summary show, read from the model only, and
// the parts drawn for the style sheet (cards next to the table, top bar, shortcuts, section switch).
import { describe, expect, it } from 'vitest';
import { DetailView } from './DetailView';
import { ListView } from './ListView';
import { RecordCards } from './RecordCards';
import { cardOf, phoneOf } from './mobile';
import { columnsOf, viewOf } from './layout';
import type { EngineUiModel, ListPage } from './types';
import { uiModel } from './testing/fixtures';
import { html } from './testing/render';

const base = uiModel('lead');
// The fixture has no lead workflow (see testing/fixtures.ts), so the stages are given here.
const model: EngineUiModel = { ...base, stages: { field: 'status', states: ['NEW', 'CONVERTED'], ends: ['CONVERTED'], details: [] }, fields: base.fields.map(f => (f.key === 'phone' ? { ...f, format: 'phone' as const } : f.key === 'owner_name' ? { ...f, format: 'user' as const } : f)) };
const noop = () => undefined;
const record = { id: '1', values: { hospital_name: 'Alpha Clinic', status: 'NEW', phone: '02-123-4567', owner_name: 'Kim', business_no: '123' } };

describe('narrow-screen layout (F10-9)', () => {
  it('a phone is offered only when it can be dialled', () => {
    expect(phoneOf(model.fields, { phone: ' 02-123-4567 ' })).toBe('02-123-4567');
    expect(phoneOf(model.fields, { phone: 'javascript:alert(1)' })).toBeUndefined();
    expect(phoneOf(base.fields.map(f => ({ ...f, format: undefined })), { phone: '02-123-4567' })).toBeUndefined();
  });
  it('a card: the first column as title, the workflow state as badge, three more columns', () => {
    const columns = columnsOf(model, viewOf(model, undefined));
    const card = cardOf(model, columns);
    expect(card.title?.key).toBe(columns[0].key);
    expect(card.badge?.key).toBe('status');
    expect(card.lines.map(c => c.key)).toEqual(columns.filter(c => c.key !== columns[0].key && c.key !== 'status').slice(0, 3).map(c => c.key));
  });
  it('cards are drawn next to the table, with open and call buttons', () => {
    const page = { items: [record], offset: 0, limit: 50 } as ListPage;
    const markup = html(<ListView model={model} page={page} navigate={noop} />);
    expect(markup).toContain('<table');
    expect(markup).toContain('data-card-id="1"');
    expect(markup).toContain('href="tel:02-123-4567"');
    expect(markup).toContain('data-badge="status"');
    expect(html(<RecordCards model={model} columns={[]} rows={[]} onOpen={noop} />)).toBe('');
  });
  it('the detail: top bar, owner, badge, shortcuts, section switch, and the basic information', () => {
    const markup = html(<DetailView model={model} record={record} navigate={noop} />);
    expect(markup).toContain('data-mobile-view="summary"');
    expect(markup).toContain('class="engine-m-top"');
    expect(markup).toMatch(/class="engine-m-owner">[^<]+(<!-- -->)?: (<!-- -->)?Kim</);
    expect(markup).toContain('engine-badge engine-m-badge');
    expect(markup.match(/href="tel:02-123-4567"/g)).toHaveLength(1);
    expect(markup.match(/data-mobile-tab="\w+"/g)).toEqual(['data-mobile-tab="summary"', 'data-mobile-tab="info"', 'data-mobile-tab="related"']);
    expect(markup).toContain('data-basic-field="phone"');
    expect(markup).not.toContain('data-basic-field="hospital_name"');
    expect(markup).not.toContain('data-basic-field="status"');
  });
  it('a locked record has no edit shortcut', () => {
    expect(html(<DetailView model={model} record={record} navigate={noop} editable={false} />)).not.toContain('data-edit');
  });
});
