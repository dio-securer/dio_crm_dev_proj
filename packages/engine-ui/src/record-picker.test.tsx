// Record names on the screens (F11-2): a reference value reads as the record's name (or "not visible"), the detail links
// to a record the user can read, and a reference field or action input is a picker by name when the host can look up.
import { describe, expect, it } from 'vitest';
import { ActionPanel } from './ActionPanel';
import { DetailView } from './DetailView';
import { RecordForm } from './RecordForm';
import { RecordPicker } from './RecordPicker';
import { TEXT, displayValue, textOf } from './text';
import type { EngineUiModel } from './types';
import { CONTACT, uiModel } from './testing/fixtures';
import { html } from './testing/render';

const base = uiModel('contact');
const model: EngineUiModel = { ...base, fields: base.fields.map(f => (f.key === 'account_ref' ? { ...f, lookup: true as const } : f)) };
const ref = model.fields.find(f => f.key === 'account_ref')!;
const noop = () => undefined;
const find = async () => [{ id: '3', name: 'Seoul' }];

describe('reference names (F11-2)', () => {
  it('reads a reference value as the name; null is "not visible"; without a label the number stays', () => {
    expect(displayValue(model, ref, '3', { labels: { account_ref: { 3: 'Seoul' } } })).toBe('Seoul');
    expect(displayValue(model, ref, '3', { labels: { account_ref: { 3: null } } })).toBe(textOf(model, TEXT.refHidden));
    expect(displayValue(model, ref, '3', { labels: { account_ref: { 3: '' } } })).toBe('#3');
    expect(displayValue(model, ref, '3', { labels: { account_ref: {} } })).toBe('3');
    expect(displayValue(model, ref, '3')).toBe('3');
    expect(displayValue(model, ref, 'constructor', { labels: { account_ref: {} } })).toBe('constructor');
  });

  it('links a readable record on the detail, and names an unreadable one without a link', () => {
    const named = html(<DetailView model={model} record={{ ...CONTACT, labels: { account_ref: { 3: 'Seoul' } } }} navigate={noop} />);
    expect(named).toContain('data-ref-link="account_ref"');
    expect(named).toContain('>Seoul</button>');
    const hidden = html(<DetailView model={model} record={{ ...CONTACT, labels: { account_ref: { 3: null } } }} navigate={noop} />);
    expect(hidden).not.toContain('data-ref-link');
    expect(hidden).toContain(textOf(model, TEXT.refHidden));
  });

  it('draws a picker with the current name on the form when the host can look up; a number box otherwise', () => {
    const record = { ...CONTACT, labels: { account_ref: { 3: 'Seoul' } } };
    const picker = html(<RecordForm model={model} mode="edit" record={record} onSubmit={noop} onCancel={noop} findRecords={find} />);
    expect(picker).toContain('data-ref-input="account_ref"');
    expect(picker).toContain('<input id="engine-field-account_ref" type="hidden" name="account_ref" value="3"/>');
    expect(picker).toContain('data-ref-current="true">Seoul</output>');
    const plain = html(<RecordForm model={model} mode="edit" record={record} onSubmit={noop} onCancel={noop} />);
    expect(plain).not.toContain('data-ref-input');
  });

  it('a picker under a parent waits for the parent', () => {
    const waiting = html(<RecordPicker model={model} id="x" name="c" object="contact" value="" disabled={false} required={false} parent={{ field: 'account', value: '' }} findRecords={find} onChange={noop} />);
    expect(waiting).toMatch(/<input type="search"[^>]*disabled=""[^>]*placeholder="[^"]*"/);
    expect(waiting).toContain(`placeholder="${textOf(model, TEXT.refParentFirst)}"`);
    const ready = html(<RecordPicker model={model} id="x" name="c" object="contact" value="" disabled={false} required={false} parent={{ field: 'account', value: '3' }} findRecords={find} onChange={noop} />);
    expect(ready).not.toContain('disabled=""');
  });

  it('draws reference inputs of an action as pickers when they name their records', () => {
    const convert = { ...model, actions: [{ key: 'convert', label: 'Convert', confirm: 'Sure?', permission: 'lead.convert', inputs: [
      { key: 'existing_account', label: 'Account', type: 'reference' as const, referenceObject: 'account', lookup: true as const, required: false },
      { key: 'existing_contact', label: 'Contact', type: 'reference' as const, referenceObject: 'contact', lookup: true as const, within: { input: 'existing_account', field: 'account' }, required: false },
      { key: 'number', label: 'Number', type: 'reference' as const, referenceObject: 'nameless', required: false }] }] };
    const open = html(<ActionPanel model={convert} run={async () => undefined} onDone={noop} initialOpen="convert" findRecords={find} />);
    expect(open).toContain('data-ref-input="existing_account"');
    expect(open).toContain('data-ref-input="existing_contact"');
    expect(open).toContain(`placeholder="${textOf(model, TEXT.refParentFirst)}"`);
    expect(open).toMatch(/<input name="number" type="text" inputMode="numeric"\/>|<input type="text" inputMode="numeric" name="number"\/>/);
    const without = html(<ActionPanel model={convert} run={async () => undefined} onDone={noop} initialOpen="convert" />);
    expect(without).not.toContain('data-ref-input');
  });
});
