// F16-4: the lines table of a record (a contract's payment plans): rows as inputs, the total against the contract amount,
// the divide tool, read-only when the record cannot be edited; the divide arithmetic leaves the remainder on the last row.
import { describe, expect, it, vi } from 'vitest';
import { LinesTable } from './LinesEditor';
import type { LineDraft } from './LinesEditor';
import { dividedRows, splitAmounts, sumOf } from './lines';
import { uiModel } from './testing/fixtures';
import { all, html } from './testing/render';

const contract = uiModel('contract', 'en-US', { read: true, create: true, edit: true } as any);
const plans = uiModel('payment_schedule');
const def = contract.lines![0];
const draft = (amount: string, id?: string): LineDraft => ({ ...(id ? { id } : {}), values: { method: 'V01', first_date: '2026-12-10', first_amount: amount, installments: '', description: '' } });
const handlers = () => ({ onChange: vi.fn(), onRemove: vi.fn(), onSave: vi.fn() });

describe('the lines table (F16-4)', () => {
  it('divides in whole units with the remainder last, and sums only numbers', () => {
    expect(splitAmounts(1000, 3)).toEqual([333, 333, 334]);
    expect(splitAmounts(1000, 0)).toEqual([]);
    expect(sumOf(['300', '', 'x', '200.5', true])).toBe(500.5);
  });

  it('shows the payment plan columns, the row numbers, the total and the difference to the contract amount', () => {
    expect(def).toMatchObject({ object: 'payment_schedule', via: 'contract', numberField: 'line_no', split: { amount: 'first_amount', of: 'amount' } });
    const markup = html(<LinesTable model={contract} child={plans} def={def} rows={[draft('300', '1'), draft('500')]} target={1000} editable {...handlers()} />);
    expect(all(markup, /data-line="(\d+)"/g)).toEqual(['0', '1']);
    expect(all(markup, /data-line-field="([a-z_]+)"/g).slice(0, 5)).toEqual(['method', 'first_date', 'first_amount', 'installments', 'description']);
    expect(markup).toMatch(/data-lines-total[^>]*>800</);
    expect(markup).toMatch(/data-lines-diff[^>]*>200</);
    expect(markup).toContain('data-line-split');
    expect(markup).toContain('data-lines-save');
  });

  it('is read-only without the right to edit: no inputs, no buttons', () => {
    const markup = html(<LinesTable model={contract} child={plans} def={def} rows={[draft('300', '1')]} target={1000} editable={false} {...handlers()} />);
    expect(markup).not.toContain('<input');
    expect(markup).not.toContain('data-lines-save');
    expect(markup).not.toContain('data-line-remove');
  });

  it('the divide tool fills the amounts and hands the dropped stored rows back', () => {
    const blank = () => draft('');
    const three = dividedRows([draft('1', '1'), draft('2', '2'), draft('3')], 2, 1000, 'first_amount', blank, 100)!;
    expect(three.rows.map(r => [r.id, r.values.first_amount])).toEqual([['1', '500'], ['2', '500']]);
    expect(three.dropped.map(r => r.values.first_amount)).toEqual(['3']);
    const more = dividedRows([draft('1', '1')], 3, 1000, 'first_amount', blank, 100)!;
    expect(more.rows.map(r => [r.id, r.values.first_amount])).toEqual([['1', '333'], [undefined, '333'], [undefined, '334']]);
    expect(dividedRows([], 0, 1000, 'first_amount', blank, 100)).toBeUndefined();
  });
});
