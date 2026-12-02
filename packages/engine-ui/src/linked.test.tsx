// Linked choices on the form (F10-2): the district list follows the province, waits for it, and empties when it changes.
import { describe, expect, it } from 'vitest';
import { RecordForm } from './RecordForm';
import { linkedOptions, setLinked } from './form-values';
import type { EngineUiModel, UiField } from './types';
import { uiModel } from './testing/fixtures';
import { all, html } from './testing/render';

const base = uiModel('lead');
const sido: Partial<UiField> = { type: 'enum', options: [{ code: '11', label: 'Seoul' }, { code: '41', label: 'Gyeonggi-do' }] };
const sigungu: Partial<UiField> = { type: 'enum', dependsOn: 'sido', options: [{ code: '11110', label: 'Jongno-gu', parent: '11' }, { code: '41111', label: 'Suwon Jangan-gu', parent: '41' }, { code: '41113', label: 'Suwon Gwonseon-gu', parent: '41' }] };
const model: EngineUiModel = { ...base, fields: base.fields.map(f => (f.key === 'sido' ? { ...f, ...sido } : f.key === 'sigungu' ? { ...f, ...sigungu } : f)) };
const field = (key: string) => model.fields.find(f => f.key === key)!;
const noop = () => undefined;
const select = (markup: string, key: string) => new RegExp(`<select[^>]*id="engine-field-${key}"[^>]*>(.*?)</select>`).exec(markup) ?? ['', ''];

describe('linked choices (F10-2)', () => {
  it('offers only the children of the value above, none while it is empty', () => {
    expect(linkedOptions(field('sigungu'), '41').map(o => o.code)).toEqual(['41111', '41113']);
    expect(linkedOptions(field('sigungu'), '')).toEqual([]);
    expect(linkedOptions(field('sido'), undefined).map(o => o.code)).toEqual(['11', '41']);
  });

  it('changing the value above empties the field below; setting the same value keeps it', () => {
    const state = { sido: '41', sigungu: '41111' };
    expect(setLinked(model.fields, state, 'sido', '11')).toEqual({ sido: '11', sigungu: '' });
    expect(setLinked(model.fields, state, 'sido', '41')).toEqual(state);
    expect(setLinked(model.fields, state, 'sigungu', '41113')).toEqual({ sido: '41', sigungu: '41113' });
  });

  it('the form locks the district until a province is chosen, then lists its districts', () => {
    const empty = html(<RecordForm model={model} mode="create" onSubmit={noop} onCancel={noop} />);
    expect(select(empty, 'sigungu')[0]).toContain('disabled=""');
    const chosen = html(<RecordForm model={model} mode="create" onSubmit={noop} onCancel={noop} initialInput={{ sido: '41' }} />);
    expect(select(chosen, 'sigungu')[0]).not.toContain('disabled=""');
    expect(all(select(chosen, 'sigungu')[1], /<option value="([^"]*)"/g)).toEqual(['', '41111', '41113']);
  });

  it('on edit the stored province counts as the value above', () => {
    const markup = html(<RecordForm model={model} mode="edit" record={{ id: '1', values: { hospital_name: 'H', sido: '11', sigungu: '11110' } }} onSubmit={noop} onCancel={noop} />);
    expect(all(select(markup, 'sigungu')[1], /<option value="([^"]*)"/g)).toEqual(['', '11110']);
  });
});
