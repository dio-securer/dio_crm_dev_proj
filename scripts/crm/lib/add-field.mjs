// `crm add-field` (F8-4, docs/framework/design/F8-fields.md §8): adds one field to an engine object in the repository's
// metadata/ files, with the same change and checks as the field editor (the engine's applyFieldChanges, then the load
// checks). The result goes to a PR like any other metadata change; nothing is published. Needs the engine build
// (packages/engine/dist): without it the command stops with code 2 and writes nothing. With --dry-run it only reports.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { planAddField } from './scaffold.mjs';

export const CHECK_FAILED_EXIT = 1;
export const USAGE_EXIT = 2;
const VALUE_FLAGS = ['--label-ko', '--label-en', '--max-length', '--option', '--screen', '--companies'];
const REPEATED = ['--option', '--screen'];
export const ADD_FIELD_USAGE = '사용법: crm add-field <개체> <필드> <종류> --label-ko <이름> --label-en <이름> [--required] [--max-length N] '
  + '[--option CODE:한국어:English ...] [--screen 화면:구역 ...] [--companies 법인코드,법인코드] [--dry-run] [--json]';

/** Positional arguments and options; `{ error }` for anything it does not know. */
export function parseAddField(args) {
  const rest = [], flags = { option: [], screen: [] };
  for (let i = 0; i < args.length; i += 1) {
    const cut = args[i].startsWith('--') ? args[i].indexOf('=') : -1;
    const [name, inline] = cut > 0 ? [args[i].slice(0, cut), args[i].slice(cut + 1)] : [args[i]];
    if (['--json', '--required', '--dry-run'].includes(name) && inline === undefined) flags[name.slice(2).replace('-run', 'Run')] = true;
    else if (VALUE_FLAGS.includes(name)) {
      const value = inline ?? args[i + 1];
      if (value === undefined || value === '') return { error: `${name} 에는 값이 필요합니다.` };
      if (inline === undefined) i += 1;
      const key = name.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      if (REPEATED.includes(name)) flags[key].push(value); else if (flags[key] !== undefined) return { error: `${name} 를 두 번 적었습니다.` }; else flags[key] = value;
    } else if (name.startsWith('-')) return { error: `알 수 없는 옵션: ${args[i]}` };
    else rest.push(args[i]);
  }
  return { rest, flags };
}

/** The editor's change (an `add` change list entry) from the parsed arguments; `{ error }` for a usage mistake. */
export function changeOf(rest, flags) {
  const planned = planAddField(rest);
  if (!planned.ok) return { error: planned.error };
  const { object, field, type } = planned.plan;
  if (!flags.labelKo || !flags.labelEn) return { error: '--label-ko 와 --label-en 이 모두 필요합니다.' };
  if (flags.maxLength !== undefined && !/^[0-9]+$/.test(flags.maxLength)) return { error: '--max-length 는 숫자입니다.' };
  if (type !== 'enum' && flags.option.length) return { error: '--option 은 enum 필드에만 씁니다.' };
  const options = [];
  for (const o of flags.option) {
    const [code, ko, en, ...more] = o.split(':');
    if (!code || !ko || !en || more.length) return { error: `--option "${o}" 는 CODE:한국어:English 형식입니다.` };
    options.push({ code, labels: { 'ko-KR': ko, 'en-US': en } });
  }
  // F13-3: the companies that use the field, by company code; without --companies every company uses it.
  const companies = flags.companies === undefined ? undefined : flags.companies.split(',').map(c => c.trim()).filter(Boolean);
  if (companies && (!companies.length || companies.some(c => !/^[A-Za-z0-9_-]{1,30}$/.test(c)))) return { error: '--companies 는 쉼표로 나눈 법인 코드입니다(예: DIO,PT).' };
  const place = [];
  for (const s of flags.screen) {
    const [screen, section, ...more] = s.split(':');
    if (!screen || !section || more.length) return { error: `--screen "${s}" 는 화면:구역 형식입니다.` };
    place.push({ screen, section });
  }
  return { object, change: {
    op: 'add', field: { key: field, type, required: flags.required === true, ...(flags.maxLength !== undefined ? { maxLength: Number(flags.maxLength) } : {}),
      ...(companies ? { companyCodes: companies } : {}) },
    labels: { 'ko-KR': flags.labelKo, 'en-US': flags.labelEn }, ...(type === 'enum' ? { options } : {}), ...(place.length ? { place } : {}),
  } };
}

export function readMetadata(root) {
  const out = [];
  const walk = dir => {
    for (const e of fs.readdirSync(path.join(root, dir), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel); else if (e.isFile()) out.push({ path: rel, content: fs.readFileSync(path.join(root, rel), 'utf8') });
    }
  };
  walk('metadata');
  return out;
}

/** Runs the command; returns `{ exitCode, result }` (result: what to print as JSON, or a text line in `text`). */
export function runAddField(root, args, today = new Date().toISOString().slice(0, 10)) {
  const parsed = parseAddField(args);
  if (parsed.error) return { exitCode: USAGE_EXIT, error: parsed.error };
  const made = changeOf(parsed.rest, parsed.flags);
  if (made.error) return { exitCode: USAGE_EXIT, error: made.error };
  const dist = path.join(root, 'packages/engine/dist/index.js');
  if (!fs.existsSync(dist)) return { exitCode: USAGE_EXIT, error: '엔진 빌드가 없습니다. 먼저 pnpm build 를 돌리세요.' };
  const engine = createRequire(import.meta.url)(dist);
  const files = readMetadata(root);
  const model = engine.loadRuntimeModel(files).model;
  if (!model) return { exitCode: USAGE_EXIT, error: '지금 metadata/ 가 검사를 통과하지 못합니다. pnpm crm check 로 먼저 고치세요.' };
  if (!model.object(made.object)) return { exitCode: CHECK_FAILED_EXIT, refusals: [{ path: 'object', reason: 'NOT_FOUND', detail: made.object }] };
  const applied = engine.applyFieldChanges(files, model.bundle, made.object, [made.change], today);
  if (applied.refusals.length) return { exitCode: CHECK_FAILED_EXIT, refusals: applied.refusals };
  const loaded = engine.loadRuntimeModel(applied.files);
  const errors = loaded.issues.filter(i => i.severity === 'error').map(i => ({ code: i.code, path: i.path }));
  if (!loaded.model) return { exitCode: CHECK_FAILED_EXIT, issues: errors };
  const before = new Map(files.map(f => [f.path, f.content]));
  const written = applied.files.filter(f => before.get(f.path) !== f.content).map(f => f.path).sort();
  if (!parsed.flags.dryRun) for (const f of applied.files) if (written.includes(f.path)) {
    fs.mkdirSync(path.dirname(path.join(root, f.path)), { recursive: true });
    fs.writeFileSync(path.join(root, f.path), f.content);
  }
  return { exitCode: 0, files: written, dryRun: parsed.flags.dryRun === true, change: made.change };
}
