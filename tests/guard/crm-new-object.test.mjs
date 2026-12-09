// Tests of `crm new-object` (F14-2, scripts/crm/lib/new-object.mjs): usage mistakes exit 2 and write nothing; on a copy of
// metadata/ the object's files are written by the engine's applyNewObject and pass the load checks; refusals exit 1 and
// write nothing; a grant prints the P6 declarations a person adds to guard-raises.json (the command never writes that file).
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runNewObject } from '../../scripts/crm/lib/new-object.mjs';
import { tempDir } from './sandbox.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = (...args) => spawnSync(process.execPath, ['scripts/crm/cli.mjs', 'new-object', ...args], { cwd: root, encoding: 'utf8' });
const LABELS = ['--label-ko', 'k', '--label-en', 'Visit plan'];

test('new-object: usage mistakes exit 2 and write nothing in this repository', () => {
  const snapshot = () => execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: root, encoding: 'utf8' });
  const before = snapshot();
  for (const args of [['visit_plan'], ['visit_plan', '--label-ko', 'k'], ['Visit', ...LABELS], ['a', 'b', ...LABELS], ['visit_plan', ...LABELS, '--nope'],
    ['visit_plan', ...LABELS, '--grant', 'lead_sales:write'], ['visit_plan', ...LABELS, '--menu'], ['visit_plan', ...LABELS, '--icon', 'lead']]) {
    assert.equal(cli(...args).status, 2, args.join(' '));
  }
  assert.equal(snapshot(), before);
});

test('new-object writes the object with the engine checks; refusals exit 1 and write nothing; a grant prints its declarations', () => {
  const dir = tempDir('crm-new-object-');
  fs.cpSync(path.join(root, 'metadata'), path.join(dir, 'metadata'), { recursive: true });
  const dist = path.join(root, 'packages/engine/dist/index.js');
  const args = ['visit_plan', ...LABELS, '--parent', 'account', '--menu', 'sales', '--files'];
  if (!fs.existsSync(dist)) {
    assert.deepEqual(runNewObject(dir, args), { exitCode: 2, error: '엔진 빌드가 없습니다. 먼저 pnpm build 를 돌리세요.' });
    return;
  }
  fs.mkdirSync(path.join(dir, 'packages'));
  fs.symlinkSync(path.join(root, 'packages/engine'), path.join(dir, 'packages/engine'), 'dir');
  const exists = p => fs.existsSync(path.join(dir, p));
  const dry = runNewObject(dir, [...args, '--dry-run']);
  assert.equal(dry.exitCode, 0);
  assert.equal(exists('metadata/objects/visit_plan/object.json'), false);
  const r = runNewObject(dir, args);
  assert.deepEqual([r.exitCode, r.files, r.widenings], [0, dry.files, []]);
  const own = ['access', 'fields', 'list-views', 'object', 'screens/create', 'screens/detail'].map(f => `metadata/objects/visit_plan/${f}.json`);
  assert.deepEqual(r.files, ['metadata/menu.json', ...own, 'metadata/terms/en-US/menu.json',
    'metadata/terms/en-US/visit_plan.json', 'metadata/terms/ko-KR/menu.json', 'metadata/terms/ko-KR/visit_plan.json']);
  const engine = createRequire(import.meta.url)(dist);
  const read = p => ({ path: p, content: fs.readFileSync(path.join(dir, p), 'utf8') });
  const files = fs.readdirSync(path.join(dir, 'metadata'), { recursive: true }).map(p => `metadata/${p.split(path.sep).join('/')}`)
    .filter(p => fs.statSync(path.join(dir, p)).isFile()).map(read);
  assert.ok(engine.loadRuntimeModel(files).model.object('visit_plan'));
  const after = fs.readFileSync(path.join(dir, 'metadata/menu.json'), 'utf8');
  const taken = [{ path: 'key', reason: 'KEY_TAKEN', detail: 'visit_plan' }, { path: 'menu', reason: 'KEY_TAKEN', detail: 'visit_plan' }];
  assert.deepEqual(runNewObject(dir, args), { exitCode: 1, refusals: taken });
  assert.equal(runNewObject(dir, ['goal', ...LABELS, '--parent', 'nope']).exitCode, 1);
  assert.equal(fs.readFileSync(path.join(dir, 'metadata/menu.json'), 'utf8'), after);
  assert.equal(exists('metadata/objects/goal'), false);
  const granted = runNewObject(dir, ['goal', ...LABELS, '--grant', 'lead_sales:read']);
  assert.equal(granted.exitCode, 0);
  assert.ok(granted.widenings.length > 0);
  for (const w of granted.widenings) {
    assert.deepEqual(Object.keys(w), ['rule', 'file', 'from', 'to']);
    assert.deepEqual([w.rule, w.file, w.from, w.to.kind], ['P6', 'metadata/security/profiles.json', null, 'grant-widened']);
  }
  assert.ok(granted.widenings.some(w => w.to.role === 'SALES_REP' && w.to.gained.includes('goal')), JSON.stringify(granted.widenings));
  assert.equal(exists('guard-raises.json'), false);
});
