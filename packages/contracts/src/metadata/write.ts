// filesFromBundle: writes a MetadataBundle as metadata/ files. Deterministic: same bundle, same bytes, sorted by path.
import { MAX_FILE_BYTES, MAX_FILE_LINES, byteCount, canonicalJson, lineCount } from './canonical';
import { MetadataFile } from './files';
import { OBJECT_FILES, ORG_DIR, ROOT, SECURITY_DIR, SETS_DIR, chunkName, namespaceOf, safeName, scopeKeyToDir } from './layout';
import { FieldDef, MetadataBundle, MetadataBundleInput, metadataBundleSchema } from './schemas';
import { overlayName } from './validate';
import { screenEntryFiles } from './screen-files';

/** Budget for one fields chunk, below the G03 limits so a chunk never needs a baseline entry. */
const CHUNK_LINES = MAX_FILE_LINES - 20, CHUNK_BYTES = MAX_FILE_BYTES - 1000;

function name(value: string): string {
  if (!safeName(value)) throw new Error(`UNSAFE_FILE_NAME:${value}`);
  return value;
}

/** fields.json when it fits; otherwise fields/01.json, fields/02.json, ... each within the budget. */
export function fieldEntryFiles(dir: string, fields: FieldDef[]): MetadataFile[] {
  const whole = canonicalJson({ fields });
  if (lineCount(whole) <= CHUNK_LINES && byteCount(whole) <= CHUNK_BYTES) return [{ path: `${dir}/fields.json`, content: whole }];
  const out: MetadataFile[] = [];
  let current: FieldDef[] = [];
  const flush = () => { if (current.length) out.push({ path: `${dir}/fields/${chunkName(out.length + 1)}`, content: canonicalJson({ fields: current }) }); current = []; };
  for (const f of fields) {
    const next = canonicalJson({ fields: [...current, f] });
    if (current.length && (lineCount(next) > CHUNK_LINES || byteCount(next) > CHUNK_BYTES)) flush();
    current.push(f);
  }
  flush();
  return out;
}

/** actions.json when it fits; otherwise actions/01.json, actions/02.json, ... each `{ entity, actions }` within the budget (F4-3). */
function actionFiles(dir: string, value: { entity: string; actions: unknown[] }): MetadataFile[] {
  const whole = canonicalJson(value);
  if (lineCount(whole) <= MAX_FILE_LINES && byteCount(whole) <= MAX_FILE_BYTES) return [{ path: `${dir}/actions.json`, content: whole }];
  const out: MetadataFile[] = [];
  let current: unknown[] = [];
  const flush = () => { if (current.length) out.push({ path: `${dir}/actions/${chunkName(out.length + 1)}`, content: canonicalJson({ entity: value.entity, actions: current }) }); current = []; };
  for (const a of value.actions) {
    const next = canonicalJson({ entity: value.entity, actions: [...current, a] });
    if (current.length && (lineCount(next) > CHUNK_LINES || byteCount(next) > CHUNK_BYTES)) flush();
    current.push(a);
  }
  flush();
  return out;
}

/** F15-1: security/permission-sets.json when it fits; otherwise permission-sets/01.json, ... each `{ items }` with whole sets. */
export function permissionSetFiles(items: unknown[]): MetadataFile[] {
  const dir = `${ROOT}${SECURITY_DIR}`, whole = canonicalJson({ items });
  if (lineCount(whole) <= MAX_FILE_LINES && byteCount(whole) <= MAX_FILE_BYTES) return [{ path: `${dir}/permission-sets.json`, content: whole }];
  const out: MetadataFile[] = [];
  let current: unknown[] = [];
  const flush = () => { if (current.length) out.push({ path: `${dir}/${SETS_DIR}/${chunkName(out.length + 1)}`, content: canonicalJson({ items: current }) }); current = []; };
  for (const item of items) {
    const next = canonicalJson({ items: [...current, item] });
    if (current.length && (lineCount(next) > CHUNK_LINES || byteCount(next) > CHUNK_BYTES)) flush();
    current.push(item);
  }
  flush();
  return out;
}

/** codes/<group>.json when it fits; otherwise codes/<group>/01.json, ... each a whole group with part of the values (F10-2). */
function codeFiles(group: { key: string; values: unknown[] }): MetadataFile[] {
  const dir = `${ROOT}codes/${name(group.key)}`, whole = canonicalJson(group);
  if (lineCount(whole) <= MAX_FILE_LINES && byteCount(whole) <= MAX_FILE_BYTES) return [{ path: `${dir}.json`, content: whole }];
  const out: MetadataFile[] = [];
  let current: unknown[] = [];
  const flush = () => { if (current.length) out.push({ path: `${dir}/${chunkName(out.length + 1)}`, content: canonicalJson({ ...group, values: current }) }); current = []; };
  for (const v of group.values) {
    const next = canonicalJson({ ...group, values: [...current, v] });
    if (current.length && (lineCount(next) > CHUNK_LINES || byteCount(next) > CHUNK_BYTES)) flush();
    current.push(v);
  }
  flush();
  return out;
}

export function filesFromBundle(input: MetadataBundle | MetadataBundleInput): MetadataFile[] {
  const bundle = metadataBundleSchema.parse(input);
  const files: MetadataFile[] = [];
  const put = (path: string, value: unknown) => files.push({ path: ROOT + path, content: canonicalJson(value) });
  if (bundle.menu) put('menu.json', bundle.menu);
  if (bundle.features) put('features.json', bundle.features);
  if (bundle.settings) put('settings.json', bundle.settings);
  if (bundle.notifications) put('notifications.json', bundle.notifications);
  if (bundle.deprecations.length) put('deprecations.json', { items: bundle.deprecations });
  for (const g of bundle.codes?.groups ?? []) files.push(...codeFiles(g));
  if (bundle.terms?.terms.length) put('terms/semantic.json', { terms: bundle.terms.terms });
  const byFile = new Map<string, Record<string, string>>();
  for (const t of bundle.terms?.translations ?? []) {
    const path = `terms/${t.locale}/${name(namespaceOf(t.termKey))}.json`;
    const map = byFile.get(path) ?? {};
    map[t.termKey] = t.text;
    byFile.set(path, map);
  }
  for (const [path, map] of byFile) put(path, map);
  for (const ob of bundle.objects) {
    const key = name(ob.object.key), dir = `objects/${key}`;
    const { fields, ...object } = ob.object;
    put(`${dir}/object.json`, object);
    for (const f of fieldEntryFiles(ROOT + dir, fields)) files.push(f);
    for (const s of ob.screens) { name(s.screen.screenKey); files.push(...screenEntryFiles(key, s)); }
    for (const [file, prop] of Object.entries(OBJECT_FILES)) if (ob[prop] && prop !== 'actions') put(`${dir}/${file}`, ob[prop]);
    if (ob.actions) for (const f of actionFiles(ROOT + dir, ob.actions)) files.push(f);
  }
  const overlays = new Map<string, unknown[]>();
  for (const o of bundle.overlays) {
    const path = `overlays/${o.scope}/${name(scopeKeyToDir(o.scopeKey))}/${name(overlayName(o))}.json`;
    overlays.set(path, [...(overlays.get(path) ?? []), ...o.overrides]);
  }
  for (const [path, overrides] of overlays) put(path, { overrides });
  if (bundle.permissionSets.length) files.push(...permissionSetFiles(bundle.permissionSets));
  // A profiles file is written whenever it was declared, also empty: an empty list denies everything, no file narrows nothing.
  if (bundle.profiles !== undefined) put(`${SECURITY_DIR}/profiles.json`, { items: bundle.profiles });
  for (const chart of bundle.orgCharts) put(`${SECURITY_DIR}/${ORG_DIR}/${name(chart.key)}.json`, chart);
  return files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
}
