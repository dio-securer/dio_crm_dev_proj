// Many records' owner and the duplicate notice on the screens (F10-5): check boxes only for someone who may change owners
// on a host that can; the notice names the fields and the count.
import { describe, expect, it } from 'vitest';
import { ListView } from './ListView';
import { DuplicateNote } from './OwnerChange';
import type { EngineUiModel, ListPage } from './types';
import { uiModel } from './testing/fixtures';
import { html } from './testing/render';

const base = uiModel('lead');
const page: ListPage = { items: [{ id: '1', values: { hospital_name: 'A' } }, { id: '2', values: { hospital_name: 'B' } }], offset: 0, limit: 50 } as ListPage;
const host = { findUsers: async () => [], change: async () => ({}), onDone: () => undefined, picked: new Set(['1']), toggle: () => undefined };
const noop = () => undefined;
const withOwner = (ownerChange: boolean): EngineUiModel => ({ ...base, access: { ...base.access, ownerChange } });

describe('owner change and duplicates (F10-5)', () => {
  it('check boxes only when the user may change owners and the host can', () => {
    const markup = html(<ListView model={withOwner(true)} page={page} navigate={noop} ownerChange={host} />);
    expect(markup.match(/type="checkbox"/g)?.length).toBe(2);
    expect(markup).toContain('data-owner-change');
    expect(html(<ListView model={withOwner(false)} page={page} navigate={noop} ownerChange={host} />)).not.toContain('type="checkbox"');
    expect(html(<ListView model={withOwner(true)} page={page} navigate={noop} />)).not.toContain('type="checkbox"');
  });
  it('the duplicate notice names the fields and the count', () => {
    const model: EngineUiModel = { ...base, texts: { ...base.texts, 'engine.duplicates': '{count} x {fields}' } };
    expect(html(<DuplicateNote model={model} duplicates={[{ key: ['hospital_name', 'phone'], count: 2 }]} />)).toContain('2 x Hospital name + Phone');
  });
});
