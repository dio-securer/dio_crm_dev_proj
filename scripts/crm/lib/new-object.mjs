// `crm new-object` (F14-2, docs/framework/design/F14-definition.md "새 개체 명령"): writes a new engine object's metadata set
// in the repository's metadata/ files with the engine's applyNewObject, then the load checks. The result goes to a PR like
// any other metadata change; nothing is published. A grant widens access (D08): the command prints the P6 declarations a
// person adds to guard-raises.json after approving them, and never writes that file. Needs the engine build.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { CHECK_FAILED_EXIT, USAGE_EXIT, readMetadata } from './add-field.mjs';
import { planNewObject } from './scaffold.mjs';

const VALUE_FLAGS = ['--label-ko', '--label-en', '--plural-ko', '--plural-en', '--parent', '--menu', '--icon', '--grant'];
const LEVELS = ['read', 'edit', 'all'];
export const NEW_OBJECT_USAGE = '사용법: crm new-object <이름> --label-ko <이름> --label-en <Name> [--plural-ko <이름>] [--plural-en <Name>] '
  + '[--parent <개체>] [--menu <상위 메뉴> [--icon <아이콘>]] [--grant <권한 묶음>[:read|:edit|:all] ...] [--files] [--dry-run] [--json]';

/** Positional arguments and options; `{ error }` for anything it does not know. */
export function parseNewObject(args) {
  const rest = [], flags = { grant: [] };
  for (let i = 0; i < args.length; i += 1) {
    const cut = args[i].startsWith('--') ? args[i].indexOf('=') : -1;
    const [name, inline] = cut > 0 ? [args[i].slice(0, cut), args[i].slice(cut + 1)] : [args[i]];
    if (['--json', '--files', '--dry-run'].includes(name) && inline === undefined) flags[name.slice(2).replace('-run', 'Run')] = true;
    else if (VALUE_FLAGS.includes(name)) {
      const value = inline ?? args[i + 1];
      if (value === undefined || value === '' || (inline === undefined && value.startsWith('--'))) return { error: `${name} 에는 값이 필요합니다.` };
      if (inline === undefined) i += 1;
      const key = name.slice(2).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
      if (name === '--grant') flags.grant.push(value); else if (flags[key] !== undefined) return { error: `${name} 를 두 번 적었습니다.` }; else flags[key] = value;
    } else if (name.startsWith('-')) return { error: `알 수 없는 옵션: ${args[i]}` };
    else rest.push(args[i]);
  }
  return { rest, flags };
}

/** The engine input from the parsed arguments; `{ error }` for a usage mistake. */
export function inputOf(rest, flags) {
  const planned = planNewObject(rest);
  if (!planned.ok) return { error: planned.error };
  if (!flags.labelKo || !flags.labelEn) return { error: '--label-ko 와 --label-en 이 모두 필요합니다.' };
  if ((flags.pluralKo === undefined) !== (flags.pluralEn === undefined)) return { error: '--plural-ko 와 --plural-en 은 같이 적습니다.' };
  if (flags.icon !== undefined && flags.menu === undefined) return { error: '--icon 은 --menu 와 같이 씁니다.' };
  const grants = [];
  for (const g of flags.grant) {
    const [set, level = 'all', ...more] = g.split(':');
    if (!set || more.length || !LEVELS.includes(level)) {
      return { error: `--grant "${g}" 는 권한묶음[:read|:edit|:all] 형식입니다.` };
    }
    grants.push({ set, level });
  }
  return { input: {
    key: planned.plan.object, labels: { 'ko-KR': flags.labelKo, 'en-US': flags.labelEn },
    ...(flags.pluralKo !== undefined ? { plural: { 'ko-KR': flags.pluralKo, 'en-US': flags.pluralEn } } : {}),
    ...(flags.parent !== undefined ? { parent: flags.parent } : {}),
    ...(flags.menu !== undefined ? { menu: { parentId: flags.menu, ...(flags.icon !== undefined ? { icon: flags.icon } : {}) } } : {}),
    ...(grants.length ? { grants } : {}), ...(flags.files ? { files: true } : {}),
  } };
}

/** The P6 declaration of each D08 widening, shaped as scripts/guard/lib/protect-metadata.mjs builds it. */
const declarations = issues => issues.filter(i => i.code === 'D08_GRANT_WIDENED' && i.data)
  .map(i => ({ rule: 'P6', file: 'metadata/security/profiles.json', from: null,
    to: { kind: 'grant-widened', role: i.data.role, gained: i.data.gained.join(', ') } }));

/** Runs the command; returns `{ exitCode, ... }` like runAddField. */
export function runNewObject(root, args) {
  const parsed = parseNewObject(args);
  if (parsed.error) return { exitCode: USAGE_EXIT, error: parsed.error };
  const made = inputOf(parsed.rest, parsed.flags);
  if (made.error) return { exitCode: USAGE_EXIT, error: made.error };
  const dist = path.join(root, 'packages/engine/dist/index.js');
  if (!fs.existsSync(dist)) return { exitCode: USAGE_EXIT, error: '엔진 빌드가 없습니다. 먼저 pnpm build 를 돌리세요.' };
  const load = createRequire(dist), engine = load(dist), { diffBundles } = load('@dio-crm/contracts/metadata');
  const files = readMetadata(root);
  const model = engine.loadRuntimeModel(files).model;
  if (!model) return { exitCode: USAGE_EXIT, error: '지금 metadata/ 가 검사를 통과하지 못합니다. pnpm crm check 로 먼저 고치세요.' };
  const applied = engine.applyNewObject(files, model.bundle, made.input);
  if (applied.refusals.length) return { exitCode: CHECK_FAILED_EXIT, refusals: applied.refusals };
  const loaded = engine.loadRuntimeModel(applied.files);
  const issues = loaded.issues.filter(i => i.severity === 'error').map(i => ({ code: i.code, path: i.path }));
  if (!loaded.model) return { exitCode: CHECK_FAILED_EXIT, issues };
  const before = new Map(files.map(f => [f.path, f.content]));
  const written = applied.files.filter(f => before.get(f.path) !== f.content).map(f => f.path).sort();
  if (!parsed.flags.dryRun) for (const f of applied.files) if (written.includes(f.path)) {
    fs.mkdirSync(path.dirname(path.join(root, f.path)), { recursive: true });
    fs.writeFileSync(path.join(root, f.path), f.content);
  }
  // F15-1: a file the engine dropped (the permission sets moving into chunks) leaves metadata/ too.
  const after = new Set(applied.files.map(f => f.path)), removed = files.map(f => f.path).filter(p => !after.has(p)).sort();
  if (!parsed.flags.dryRun) for (const p of removed) fs.rmSync(path.join(root, p), { force: true });
  written.push(...removed);
  const widenings = declarations(diffBundles(model.bundle, loaded.model.bundle));
  return { exitCode: 0, files: written, dryRun: parsed.flags.dryRun === true, widenings, input: made.input };
}
