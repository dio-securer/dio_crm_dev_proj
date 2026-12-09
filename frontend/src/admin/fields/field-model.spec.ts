// F8-3: the field editor's draft turns into the change list the server takes, in a fixed order; hints for keys, names,
// choices and lengths; which fields cannot be hidden.
import { describe, expect, it } from 'vitest';
import { changesOf, draftsOf, hideBlock, newField, problemsOf } from './field-model';
import type { FieldEditorModel, Labels } from './field-model';

const L = (ko: string, en: string): Labels => ({ 'ko-KR': ko, 'en-US': en });
const model: FieldEditorModel = {
  object: 'lead', label: 'Lead', locales: ['ko-KR', 'en-US'], publishedVersionId: 3, canPublish: true,
  screens: [{ key: 'create', sections: [{ id: 'info', label: 'Info' }] }, { key: 'detail', sections: [{ id: 'info', label: 'Info' }] }],
  fields: [
    { key: 'name', type: 'text', label: 'Name', labels: L('n', 'Name'), required: true, system: false, hidden: false, uses: [] },
    { key: 'note', type: 'text', label: 'Note', labels: L('m', 'Note'), required: false, system: false, hidden: false, maxLength: 500, uses: [] },
    { key: 'kind', type: 'enum', label: 'Kind', labels: L('k', 'Kind'), required: false, system: false, hidden: false, uses: [], options: [{ code: 'A', labels: L('a', 'A'), active: true }] },
    { key: 'owner', type: 'text', label: 'Owner', labels: L('o', 'Owner'), required: false, system: false, hidden: false, uses: ['objects[lead]/access/rules[#0]/ownerField'] },
    { key: 'old', type: 'text', label: 'Old', labels: L('o', 'Old'), required: false, system: false, hidden: true, uses: [] },
    { key: 'updated_at', type: 'datetime', label: 'Updated', labels: L('u', 'Updated'), required: false, system: true, hidden: false, uses: [] },
  ],
};

describe('field editor draft (F8-3)', () => {
  it('no change while the drafts are the published fields', () => {
    expect(changesOf(model, draftsOf(model), [])).toEqual([]);
    expect(problemsOf(model, draftsOf(model), [])).toEqual([]);
  });

  it('new fields first, then each field: label, hide/show, optional, length, options', () => {
    const d = draftsOf(model);
    d.name = { ...d.name, required: false, labels: L('n2 ', 'Name') };
    d.note = { ...d.note, maxLength: '800', hidden: true };
    d.kind = { ...d.kind, options: [...d.kind.options!, { code: 'B', labels: L('b', 'B'), active: true }] };
    d.old = { ...d.old, hidden: false };
    const add = { ...newField(), key: 'source', type: 'enum', labels: L('s', 'Source'), options: [{ code: 'WEB', labels: L('w', 'Web'), active: true }], place: [{ screen: 'detail', section: 'info' }] };
    expect(changesOf(model, d, [add])).toEqual([
      { op: 'add', field: { key: 'source', type: 'enum', required: false, companyCodes: [] }, labels: L('s', 'Source'), options: [{ code: 'WEB', labels: L('w', 'Web'), active: true }], place: [{ screen: 'detail', section: 'info' }] },
      { op: 'label', key: 'name', labels: L('n2', 'Name') }, { op: 'optional', key: 'name' },
      { op: 'hide', key: 'note' },
      { op: 'options', key: 'kind', options: [{ code: 'A', labels: L('a', 'A'), active: true }, { code: 'B', labels: L('b', 'B'), active: true }] },
      { op: 'show', key: 'old' },
    ]);
  });

  it('hints: key form and taken, names, choices, lengths, a required new field off the create screen', () => {
    const d = draftsOf(model);
    d.note = { ...d.note, maxLength: '100' };
    d.kind = { ...d.kind, options: [...d.kind.options!, { code: 'a', labels: L('', 'x'), active: true }] };
    const added = [{ ...newField(), key: 'x_no', labels: L('k', 'e') }, { ...newField(), key: 'name', labels: L('k', '') },
      { ...newField(), key: 'need', required: true, labels: L('k', 'e'), place: [{ screen: 'detail', section: 'info' }] }, { ...newField(), key: 'pick', type: 'enum', labels: L('k', 'e') }];
    expect(problemsOf(model, d, added)).toEqual([
      { key: 'x_no', problem: 'key' }, { key: 'name', problem: 'keyTaken' }, { key: 'name', problem: 'label' }, { key: 'need', problem: 'place' },
      { key: 'pick', problem: 'options' }, { key: 'note', problem: 'length' }, { key: 'kind', problem: 'optionCode' }, { key: 'kind', problem: 'label' },
    ]);
  });

  it('F10-1: format and range become one check change; a blank clears, min above max is a hint', () => {
    const m: FieldEditorModel = { ...model, fields: [...model.fields, { key: 'chairs', type: 'integer', label: 'Chairs', labels: L('c', 'Chairs'), required: false, system: false, hidden: false, uses: [], min: 0, max: 50 }] };
    const d = draftsOf(m);
    d.note = { ...d.note, format: 'email' };
    d.chairs = { ...d.chairs, min: '', max: '80' };
    expect(changesOf(m, d, [])).toEqual([{ op: 'check', key: 'note', format: 'email' }, { op: 'check', key: 'chairs', min: null, max: 80 }]);
    d.chairs = { ...d.chairs, min: '90' };
    expect(problemsOf(m, d, [])).toEqual([{ key: 'chairs', problem: 'range' }]);
  });

  it('F10-3: a text field turned into a choice is one type change with its choices, and needs valid choices', () => {
    const d = draftsOf(model);
    d.note = { ...d.note, maxLength: '900', toEnum: [{ code: 'A', labels: L('a', 'A'), active: true }] };
    expect(changesOf(model, d, [])).toEqual([{ op: 'type', key: 'note', to: 'enum', options: [{ code: 'A', labels: L('a', 'A'), active: true }] }]);
    d.note = { ...d.note, maxLength: '', toEnum: [{ code: 'a', labels: L('', 'A'), active: true }] };
    expect(problemsOf(model, d, [])).toEqual([{ key: 'note', problem: 'optionCode' }, { key: 'note', problem: 'label' }]);
  });

  it('F13-3: a new field starts with the editor\'s company; companies change as one change; bad codes are a hint', () => {
    expect(newField('PT').companies).toBe('PT');
    const m: FieldEditorModel = { ...model, fields: model.fields.map(f => (f.key === 'kind' ? { ...f, companyCodes: ['DIO'] } : f)) };
    const d = draftsOf(m);
    expect(d.kind.companies).toBe('DIO');
    expect(changesOf(m, d, [])).toEqual([]);
    d.kind = { ...d.kind, companies: 'TR, DIO  PT,' };
    d.note = { ...d.note, companies: 'PT' };
    d.updated_at = { ...d.updated_at, companies: 'PT' };
    const add = { ...newField('PT'), key: 'nif', labels: L('n', 'NIF') };
    expect(changesOf(m, d, [add])).toEqual([
      { op: 'add', field: { key: 'nif', type: 'text', required: false, companyCodes: ['PT'] }, labels: L('n', 'NIF') },
      { op: 'companies', key: 'note', companyCodes: ['PT'] },
      { op: 'companies', key: 'kind', companyCodes: ['DIO', 'PT', 'TR'] },
    ]);
    d.kind = { ...d.kind, companies: '' };
    expect(changesOf(m, d, [])).toContainEqual({ op: 'companies', key: 'kind', companyCodes: [] });
    d.note = { ...d.note, companies: 'P!' };
    expect(problemsOf(m, d, [{ ...add, companies: 'a/b' }])).toEqual([{ key: 'nif', problem: 'companies' }, { key: 'note', problem: 'companies' }]);
  });

  it('cannot hide system, required or used fields', () => {
    expect(model.fields.map(hideBlock)).toEqual(['required', undefined, undefined, 'used', undefined, 'system']);
  });
});
