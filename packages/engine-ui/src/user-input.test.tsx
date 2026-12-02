// The user picker on the form (F10-3): a `format: user` field draws the picker when the host can search users, a text box
// otherwise; the stored id is the value sent.
import { describe, expect, it } from 'vitest';
import { RecordForm } from './RecordForm';
import type { EngineUiModel } from './types';
import { uiModel } from './testing/fixtures';
import { html } from './testing/render';

const base = uiModel('lead');
const model: EngineUiModel = { ...base, fields: base.fields.map(f => (f.key === 'owner_name' ? { ...f, format: 'user' as const } : f)) };
const noop = () => undefined;
const find = async () => [{ id: 'U1', name: 'Kim', unit: null }];

describe('user picker (F10-3)', () => {
  it('draws the picker with the stored id as the value, and a search box', () => {
    const markup = html(<RecordForm model={model} mode="edit" record={{ id: '1', values: { hospital_name: 'H', owner_name: 'U9' } }} onSubmit={noop} onCancel={noop} findUsers={find} />);
    expect(markup).toContain('data-user-input="owner_name"');
    expect(markup).toContain('<input id="engine-field-owner_name" type="hidden" name="owner_name" value="U9"/>');
    expect(markup).toContain('data-user-search');
  });
  it('is a text box when the host cannot search users', () => {
    const markup = html(<RecordForm model={model} mode="create" onSubmit={noop} onCancel={noop} />);
    expect(markup).not.toContain('data-user-input');
    expect(markup).toMatch(/<input[^>]*id="engine-field-owner_name"[^>]*type="text"/);
  });
});
