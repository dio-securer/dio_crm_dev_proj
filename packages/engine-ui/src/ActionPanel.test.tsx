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
