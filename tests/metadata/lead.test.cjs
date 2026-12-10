// F1-2: the lead object in metadata/ must match what the existing lead contracts already name, in both directions.
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const m = require('../../packages/contracts/dist/metadata');
const contracts = require('../../packages/contracts/dist');
const grid = require('../../packages/contracts/dist/lead-grid-columns');

const root = path.resolve(__dirname, '..', '..');
function metadataFiles(dir = path.join(root, 'metadata')) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return metadataFiles(full);
    return [{ path: path.relative(root, full).split(path.sep).join('/'), content: fs.readFileSync(full, 'utf8') }];
  });
}
/** Contract column id (lead.hospitalName) -> metadata field key (hospital_name). */
const fieldKey = id => id.replace(/^lead\./, '').replace(/[A-Z]/g, c => `_${c.toLowerCase()}`);

/**
 * Fields the engine lead has beyond the old lead grid contract, each decided by dio (F3-5): the HIRA sync exclusion flag
 * is a common read-only field; the converted_* references are filled only by the conversion action (F3-6 design); inflow_source is
 * the F8 sample field added with `pnpm crm add-field` (F8 design, 2026-12-01); lead_source, eupmyeondong and open_date
 * carry old lead columns for the F9 migration (F9 design, 2026-12-01); the F10-6 fields come from the current CRM manual
 * (F10 design §7, approved 2026-12-02). Everything else must still match the contracts in both directions.
 */
const ENGINE_ONLY = { hira_sync_exclude_yn: 'boolean', converted_account: 'reference', converted_contact: 'reference', converted_opportunity: 'reference', status_change_reason: 'text',
  inflow_source: 'enum', lead_source: 'enum', eupmyeondong: 'text', open_date: 'date',
  interest_product: 'text', mql: 'boolean', keyman_title: 'enum', keyman_note: 'text', chair_count: 'integer', staff_count: 'integer', pay_doctor_count: 'integer',
  monthly_implant_count: 'integer', monthly_sales: 'decimal', other_brand_ratio: 'decimal', system_note: 'text', has_lab: 'boolean', has_ct: 'boolean',
  has_scanner: 'boolean', has_activator: 'boolean', has_3d_printer: 'boolean', has_milling: 'boolean', exclusion_detail: 'text', map_exclude: 'boolean',
  hospital_type: 'enum', doctor_count: 'integer', specialist_count: 'integer', website: 'text', zip_code: 'text',
  // REQ-7: the HIRA prospects run.
  encrypted_institution_code: 'text', hira_sggu_code: 'text', hira_check: 'enum', hira_assign: 'enum' };
/** Old contract columns that are choices since F10-6 (text before). */
const NOW_ENUM = ['keyman_type', 'main_system', 'sub_system', 'exclusion_reason', 'sido', 'sigungu'];

const loaded = m.bundleFromFiles(metadataFiles());
const lead = () => loaded.bundle.objects.find(o => o.object.key === 'lead');

test('the metadata folder loads and validates without errors', () => {
  assert.deepEqual(loaded.issues, []);
  assert.deepEqual(m.validateBundle(loaded.bundle).map(i => `${i.code} ${i.path}`), []);
  assert.ok(lead(), 'metadata/objects/lead is missing');
});

test('lead fields are exactly the column ids of the lead contracts', () => {
  const ids = new Set([
    ...grid.leadGridCandidates.map(c => c.fieldId), ...grid.leadBaseColumnIds, ...grid.leadManagedColumnIds,
    ...grid.leadLegacyDisplayColumns.map(c => c.fieldId), 'lead.updatedAt',
  ]);
  const fromContracts = [...[...ids].map(fieldKey), ...Object.keys(ENGINE_ONLY)].sort();
  const fromMetadata = lead().object.fields.map(f => f.key).sort();
  assert.deepEqual(fromMetadata, fromContracts);
});

test('the default list view is the managed column order of the lead grid', () => {
  const view = lead().listViews.views.find(v => v.key === 'hq_default');
  assert.deepEqual(view.columns, grid.leadManagedColumnIds.map(fieldKey));
  // lead-grid-settings.ts allows sorting by lead.updatedAt only, so that field must be comparable.
  const updated = lead().object.fields.find(f => f.key === fieldKey('lead.updatedAt'));
  assert.ok(m.COMPARABLE_TYPES.includes(updated.type));
  assert.equal(updated.type, 'datetime');
  assert.deepEqual(view.sort, [{ field: 'updated_at', direction: 'DESC' }]);
});

test('every lead field has its expected type', () => {
  const types = Object.fromEntries(lead().object.fields.map(f => [f.key, f.type]));
  const expected = Object.fromEntries(Object.keys(types).map(key => [key, 'text']));
  Object.assign(expected, { status: 'enum', updated_at: 'datetime' }, ENGINE_ONLY, Object.fromEntries(NOW_ENUM.map(k => [k, 'enum'])));
  assert.deepEqual(types, expected);
});

test('the lead_status code group is LeadStatus', () => {
  const status = lead().object.fields.find(f => f.key === 'status');
  assert.equal(status.type, 'enum');
  const group = loaded.bundle.codes.groups.find(g => g.key === status.enumCodeGroup);
  assert.deepEqual(group.values.map(v => v.code), [...contracts.LEAD_STATUSES]);
});
