#!/usr/bin/env node
// Framework command line: `pnpm crm <command>`. Korean text for people, stable JSON for machines (`--json`).
// Exit codes: 0 ok, 1 a check failed, 2 usage error or a check could not run, 3 command not implemented yet.
// Nothing here reads an environment variable, and no option changes which steps `verify` runs.
// Every path is taken from where this file is, never from the current folder, so `node <repo>/scripts/crm/cli.mjs` works anywhere.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyData, renderClassify } from './lib/classify.mjs';
import { notPassedLine, stepLine } from './lib/report.mjs';
import { runCommand } from './lib/run.mjs';
import { ADD_FIELD_USAGE, runAddField } from './lib/add-field.mjs';
import { NEW_OBJECT_USAGE, runNewObject } from './lib/new-object.mjs';
import { runVerify } from './lib/verify.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const GUARD = 'scripts/guard/run.mjs';
const GUARD_RESULT = '.guard/guard-result.json';
const USAGE_EXIT = 2;

const COMMANDS = [
  ['check', '가드를 돌리고 결과를 보여 준다. 종료 코드는 가드와 같다.'],
  ['verify [--base <ref>]', '가드, 보호 검사, 가드 테스트, 빌드, 테스트, HQ 검사를 차례로 돌리고 증거 꾸러미를 만든다.'],
  ['classify', '요청 분류서(유형 A/B/C/D)를 출력한다. 코드를 쓰기 전에 채운다.'],
  ['new-object <이름>', '새 엔진 개체의 설정 파일 한 벌을 metadata/ 에 만든다(엔진 검사). --label-ko, --label-en 필수. '
    + '--parent 상위 개체, --menu 메뉴, --grant 권한 묶음(승인 선언을 보여 줌), --files 파일 첨부. --dry-run 은 쓰지 않고 보고만.'],
  ['add-field <개체> <필드> <종류>', '엔진 개체에 필드를 더해 metadata/ 파일을 고친다(필드 편집기와 같은 검사). --label-ko, --label-en 필수. --companies 쓰는 법인. --dry-run 은 쓰지 않고 보고만.'],
  ['help', '이 도움말.'],
];

function help() {
  const width = Math.max(...COMMANDS.map(([name]) => name.length));
  return ['사용법: pnpm crm <명령> [--json]', '', ...COMMANDS.map(([name, what]) => `  ${name.padEnd(width)}  ${what}`), '',
    '종료 코드: 0 통과, 1 검사 실패, 2 사용법 오류 또는 검사를 돌리지 못함, 3 아직 구현하지 않은 명령.',
    'pnpm 명령은 저장소 맨 위 폴더에서 돌린다. 하위 폴더에서는 node <저장소 경로>/scripts/crm/cli.mjs <명령> 으로 부른다.'].join('\n');
}

const print = value => console.log(typeof value === 'string' ? value : JSON.stringify(value, null, 2));
function usage(message, json) {
  if (json) print({ ok: false, exitCode: USAGE_EXIT, error: message }); else console.error(`[crm] ${message}\n\n${help()}`);
  return USAGE_EXIT;
}

/** Splits flags from positional arguments. `valueFlags` take one value (`--base x` or `--base=x`). Unknown flags are errors. */
function parse(args, valueFlags = []) {
  const flags = {};
  const rest = [];
  for (let i = 0; i < args.length; i += 1) {
    const cut = args[i].startsWith('--') ? args[i].indexOf('=') : -1;
    const [name, inline] = cut > 0 ? [args[i].slice(0, cut), args[i].slice(cut + 1)] : [args[i]];
    if (name === '--json' && inline === undefined) flags.json = true;
    else if (valueFlags.includes(name)) {
      flags[name.slice(2)] = inline ?? args[i + 1] ?? '';
      if (inline === undefined) i += 1;
    } else if (name.startsWith('-')) return { error: `알 수 없는 옵션: ${args[i]}` };
    else rest.push(args[i]);
  }
  return { flags, rest };
}

function check(flags) {
  // With --json the guard's own text is not shown; the result file it wrote is printed instead.
  const resultFile = path.join(root, GUARD_RESULT);
  if (flags.json) fs.rmSync(resultFile, { force: true });
  const ran = runCommand([process.execPath, GUARD], { cwd: root, capture: flags.json });
  const exitCode = ran.exitCode ?? USAGE_EXIT;
  if (flags.json) {
    let result = null;
    try { result = JSON.parse(fs.readFileSync(resultFile, 'utf8')); } catch { /* the guard stopped before writing a result */ }
    print({ ok: exitCode === 0, exitCode, guard: result });
  }
  return exitCode;
}

function verify(flags) {
  if (flags.base === '') return usage('--base 에는 기준 ref 가 필요합니다. 예: --base origin/main', flags.json);
  if (!flags.json) console.log('[crm] verify 를 시작합니다. 몇 분 걸립니다.');
  let ran;
  try { ran = runVerify({ root, base: flags.base ?? null, onStep: step => { if (!flags.json) console.log(stepLine(step)); } }); } catch (error) {
    // Nothing ran and nothing was written (for example the evidence folder is a symbolic link): an error, never a pass.
    const message = String(error.message ?? error);
    if (flags.json) print({ ok: false, exitCode: USAGE_EXIT, verdict: 'ERROR', error: message }); else console.error(`[crm] 판정: ERROR  ${message}`);
    return USAGE_EXIT;
  }
  const { evidence, dir, removed } = ran;
  const where = path.relative(root, dir).split(path.sep).join('/');
  if (flags.json) print(evidence);
  else {
    console.log(`\n[crm] 판정: ${evidence.verdict}  (증거 종류 ${evidence.evidenceKind}${evidence.dirty ? ', 커밋하지 않은 변경 포함' : ''})`);
    console.log(`[crm] ${notPassedLine(evidence)}`);
    console.log(`[crm] 증거 꾸러미: ${where}/evidence.json, ${where}/summary.md`);
    if (removed.length) console.log(`[crm] 다른 커밋의 증거 꾸러미 ${removed.length}개를 지웠습니다: ${removed.join(', ')}`);
  }
  return evidence.exitCode;
}

function newObject(args, json) {
  const r = runNewObject(root, args);
  if (r.error) return usage(`${r.error}\n${NEW_OBJECT_USAGE}`, json);
  if (json) { print({ ok: r.exitCode === 0, ...r }); return r.exitCode; }
  if (r.exitCode !== 0) {
    const refusals = (r.refusals ?? []).map(x => `  ${x.reason} ${x.path}${x.detail ? ` ${x.detail}` : ''}`);
    const lines = [...refusals, ...(r.issues ?? []).map(x => `  ${x.code} ${x.path}`)];
    console.error(`[crm] 만들 수 없습니다:\n${lines.join('\n')}`);
    return r.exitCode;
  }
  console.log(`[crm] ${r.dryRun ? '쓸 파일(--dry-run, 쓰지 않음)' : '만든·고친 파일'}:\n${r.files.map(f => `  ${f}`).join('\n')}`);
  if (r.widenings.length) {
    console.log('[crm] 권한이 넓어집니다. 사람이 승인하면 guard-raises.json 의 raises 에 아래 선언을 reason, changeId 와 함께 넣습니다:');
    console.log(JSON.stringify(r.widenings, null, 2));
  }
  return 0;
}

function addField(args, json) {
  const r = runAddField(root, args);
  if (r.error) return usage(`${r.error}\n${ADD_FIELD_USAGE}`, json);
  if (json) { print({ ok: r.exitCode === 0, ...r }); return r.exitCode; }
  if (r.exitCode === 0) console.log(`[crm] ${r.dryRun ? '쓸 파일(--dry-run, 쓰지 않음)' : '고친 파일'}:\n${r.files.map(f => `  ${f}`).join('\n')}`);
  else {
    const refusals = (r.refusals ?? []).map(x => `  ${x.reason} ${x.path}${x.detail ? ` ${x.detail}` : ''}`);
    const lines = [...refusals, ...(r.issues ?? []).map(x => `  ${x.code} ${x.path}`)];
    console.error(`[crm] 더할 수 없습니다:\n${lines.join('\n')}`);
  }
  return r.exitCode;
}

function main(argv) {
  const [command, ...args] = argv;
  const parsed = parse(args, command === 'verify' ? ['--base'] : []);
  const json = args.includes('--json');
  if (command === undefined) return usage('명령이 없습니다.', json);
  // add-field and new-object read their own options (add-field.mjs, new-object.mjs).
  if (command === 'add-field') return addField(args, json);
  if (command === 'new-object') return newObject(args, json);
  if (parsed.error) return usage(parsed.error, json);
  const { flags, rest } = parsed;
  const noArgs = () => (rest.length ? usage(`${command} 은 인자를 받지 않습니다: ${rest.join(' ')}`, json) : null);
  if (command === 'help' || command === '--help' || command === '-h') {
    print(json ? { commands: COMMANDS.map(([name, what]) => ({ name, what })) } : help());
    return 0;
  }
  if (command === 'check') return noArgs() ?? check(flags);
  if (command === 'verify') return noArgs() ?? verify(flags);
  if (command === 'classify') return noArgs() ?? (print(json ? classifyData() : renderClassify()), 0);
  return usage(`알 수 없는 명령: ${command}`, json);
}

try { process.exitCode = main(process.argv.slice(2)); } catch (error) {
  console.error(`[crm] 멈췄습니다: ${error.message ?? error}`);
  process.exitCode = USAGE_EXIT;
}
