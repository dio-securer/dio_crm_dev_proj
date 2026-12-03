import { describe, expect, it } from 'vitest';
import { ActionPanel, actionInputsFrom } from './ActionPanel';
import { uiModel } from './testing/fixtures';
import { html } from './testing/render';

const lead = { ...uiModel('lead'), actions: [{ key: 'convert', label: 'Convert', confirm: 'This cannot be undone.', permission: 'lead.convert', inputs: [
  { key: 'existing_account', label: 'Existing account', type: 'reference' as const, referenceObject: 'account', required: false },
  { key: 'opportunity_name', label: 'Opportunity name', type: 'text' as const, required: false, maxLength: 200 }] }] };

describe('engine action panel (F3-6)', () => {
  it('shows one button per action the model offers, and its form with inputs and the confirmation', () => {
    expect(lead.actions.map(a => a.key)).toEqual(['convert']);
    const closed = html(<ActionPanel model={lead} run={async () => undefined} onDone={() => undefined} />);
    expect(closed).toContain('data-action="convert"');
    expect(closed).toContain('>Convert</button>');
    expect(closed).not.toContain('data-action-form');
    const open = html(<ActionPanel model={lead} run={async () => undefined} onDone={() => undefined} initialOpen="convert" />);
    expect(open).toContain('This cannot be undone.');
    expect(open).toContain('name="existing_account"');
    expect(open).toContain('name="opportunity_name"');
  });

  it('shows nothing when the actor may run no action, and sends only filled inputs', () => {
    expect(html(<ActionPanel model={{ ...lead, actions: [] }} run={async () => undefined} onDone={() => undefined} />)).toBe('');
    const form = { elements: { namedItem: (n: string) => ({ existing_account: { value: ' ' }, opportunity_name: { value: ' PACS ' } } as any)[n] ?? null } };
    expect(actionInputsFrom(form, lead.actions[0])).toEqual({ opportunity_name: 'PACS' });
  });
});

describe('engine action panel: only the actions available now (F4-4)', () => {
  const two = { ...lead, actions: [...lead.actions, { key: 'exclude', label: 'Exclude', confirm: 'Exclude?', permission: 'lead.status.change', inputs: [] }] };
  it('shows only the available actions; an empty list shows nothing; no list shows every offered action', () => {
    const some = html(<ActionPanel model={two} available={['exclude']} run={async () => undefined} onDone={() => undefined} />);
    expect(some).toContain('data-action="exclude"');
    expect(some).not.toContain('data-action="convert"');
    expect(html(<ActionPanel model={two} available={[]} run={async () => undefined} onDone={() => undefined} />)).toBe('');
    const all = html(<ActionPanel model={two} run={async () => undefined} onDone={() => undefined} />);
    expect(all).toContain('data-action="convert"');
    expect(all).toContain('data-action="exclude"');
    // A form named by initialOpen that is not available is not opened.
    expect(html(<ActionPanel model={two} available={['exclude']} initialOpen="convert" run={async () => undefined} onDone={() => undefined} />)).not.toContain('data-action-form');
  });
});

describe('engine action panel: a choice input (F10-6)', () => {
  it('draws a choice input as a select of its options, required when the input is', () => {
    const exclude = { ...lead, actions: [{ key: 'exclude', label: 'Exclude', confirm: 'Exclude?', permission: 'lead.status.change', inputs: [
      { key: 'reason', label: 'Reason', type: 'enum' as const, required: true, options: [{ code: 'NOT_FIT', label: 'Not a fit' }, { code: 'OTHER', label: 'Other' }] }] }] };
    const open = html(<ActionPanel model={exclude} run={async () => undefined} onDone={() => undefined} initialOpen="exclude" />);
    expect(open).toMatch(/<select name="reason" required="">/);
    expect(open).toContain('<option value="NOT_FIT">Not a fit</option><option value="OTHER">Other</option>');
  });
});

describe('engine action panel: date, date-time and true/false inputs (F11-1)', () => {
  const plan = { ...lead, actions: [{ key: 'convert', label: 'Convert', confirm: 'Sure?', permission: 'lead.convert', inputs: [
    { key: 'close_date', label: 'Close date', type: 'date' as const, required: false },
    { key: 'at', label: 'At', type: 'datetime' as const, required: true },
    { key: 'flag', label: 'Flag', type: 'boolean' as const, required: false }] }] };
  it('draws a date, a local date-time and a check box', () => {
    const open = html(<ActionPanel model={plan} run={async () => undefined} onDone={() => undefined} initialOpen="convert" />);
    expect(open).toContain('<input type="date" name="close_date"/>');
    expect(open).toContain('<input type="datetime-local" required="" name="at"/>');
    expect(open).toContain('<input type="checkbox" name="flag"/>');
  });
  it('sends the check box as true or false and the date-time as an instant', () => {
    const form = (v: Record<string, unknown>) => ({ elements: { namedItem: (n: string) => v[n] ?? null } });
    const local = '2026-12-03T09:30';
    expect(actionInputsFrom(form({ close_date: { value: '2026-12-31' }, at: { value: local }, flag: { checked: true } }), plan.actions[0]))
      .toEqual({ close_date: '2026-12-31', at: new Date(local).toISOString(), flag: true });
    expect(actionInputsFrom(form({ flag: { checked: false } }), plan.actions[0])).toEqual({ flag: false });
  });
});
