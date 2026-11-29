import { describe, expect, it } from 'vitest';
import { HistoryList } from './HistoryList';
import { uiModel } from './testing/fixtures';
import { all, html } from './testing/render';

const contact = uiModel('contact');

describe('record history (F3-5)', () => {
  it('lists changes newest first with field and code labels', () => {
    const changes = [
      { field: 'grade', from: null, to: 'A', at: '2026-11-28T01:02:03.000Z', by: 'u1' },
      { field: 'grade', from: 'A', to: 'B', at: '2026-11-29T05:06:07.000Z', by: 'u2' },
      { field: 'gone', from: 'x', to: null, at: '2026-11-29T06:00:00.000Z', by: 'u2' },
    ];
    const markup = html(<HistoryList model={contact} changes={changes} />);
    expect(markup).toContain('data-engine="history"');
    expect(all(markup, /<tr data-field="(\w+)"/g)).toEqual(['gone', 'grade', 'grade']);
    expect(markup).toContain('<td data-change="from">EN grade.A</td><td data-change="to">EN grade.B</td>');
    expect(markup).toContain('2026-11-29 05:06');
    expect(markup).toContain('<td>gone</td>');
  });

  it('says so when there is no change', () => {
    expect(html(<HistoryList model={contact} changes={[]} />)).toContain('engine-empty');
  });
});
