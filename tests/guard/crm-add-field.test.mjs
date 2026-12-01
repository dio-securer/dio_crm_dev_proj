// Tests of `crm add-field` (F8-4, scripts/crm/lib/add-field.mjs): usage mistakes exit 2 and write nothing; on a copy of
// metadata/ the field is written with the field editor's change and checks; a refused field exits 1 and writes nothing.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { runAddField } from '../../scripts/crm/lib/add-field.mjs';
import { tempDir } from './sandbox.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const cli = (...args) => spawnSync(process.execPath, ['scripts/crm/cli.mjs', 'add-field', ...args], { cwd: root, encoding: 'utf8' });
const LABELS = ['--label-ko', 'k', '--label-en', 'e'];

test('add-field: usage mistakes exit 2 and write nothing in this repository', () => {
  const snapshot = () => execFileSync('git', ['status', '--porcelain', '--untracked-files=all'], { cwd: root, encoding: 'utf8' });
  const before = snapshot();
  for (const args of [['lead', 'planned_on', 'date'], ['lead', 'planned_on', 'date', '--label-ko', 'k'], ['lead', 'p_x', 'date', ...LABELS, '--nope'],
    ['lead', 'p_x', 'date', ...LABELS, '--option', 'A:k:e'], ['lead', 'p_x', 'enum', ...LABELS, '--option', 'A:k'],
    ['lead', 'p_x', 'text', ...LABELS, '--screen', 'detail'], ['lead', 'p_x', 'text', ...LABELS, '--max-length', 'ten']]) {
    assert.equal(cli(...args).status, 2, args.join(' '));
  }
  assert.equal(snapshot(), before);
});

test('add-field writes the field with the field editor checks; refusals exit 1 and write nothing; needs the engine build', () => {
  const dir = tempDir('crm-add-field-');
  fs.cpSync(path.join(root, 'metadata'), path.join(dir, 'metadata'), { recursive: true });
  const dist = path.join(root, 'packages/engine/dist/index.js');
  const args = ['lead', 'source_kind', 'enum', '--label-ko', 'k', '--label-en', 'Source', '--option', 'WEB:k:Web', '--option=EXPO:k:Expo',
    '--screen', 'detail:info'];
  if (!fs.existsSync(dist)) {
    // Before `pnpm build` (the guard tests run first in verify): a usage stop, nothing written.
    assert.deepEqual(runAddField(dir, args), { exitCode: 2, error: '엔진 빌드가 없습니다. 먼저 pnpm build 를 돌리세요.' });
    return;
  }
  fs.mkdirSync(path.join(dir, 'packages'));
  fs.symlinkSync(path.join(root, 'packages/engine'), path.join(dir, 'packages/engine'), 'dir');
  const read = p => fs.readFileSync(path.join(dir, p), 'utf8');
  const fields = read('metadata/objects/lead/fields.json');
  const dry = runAddField(dir, [...args, '--dry-run'], '2026-12-01');
  assert.equal(dry.exitCode, 0);
  assert.equal(read('metadata/objects/lead/fields.json'), fields);
  const r = runAddField(dir, args, '2026-12-01');
  assert.deepEqual([r.exitCode, r.files], [0, dry.files]);
  assert.deepEqual(r.files, ['metadata/codes/lead_source_kind.json', 'metadata/objects/lead/fields.json', 'metadata/objects/lead/screens/detail.json',
    'metadata/terms/en-US/lead.json', 'metadata/terms/ko-KR/lead.json']);
  const added = JSON.parse(read('metadata/objects/lead/fields.json')).fields.find(f => f.key === 'source_kind');
  assert.equal(added.enumCodeGroup, 'lead_source_kind');
  assert.deepEqual(JSON.parse(read('metadata/codes/lead_source_kind.json')).values.map(v => v.code), ['WEB', 'EXPO']);
  const after = read('metadata/objects/lead/fields.json');
  const again = { exitCode: 1, refusals: [{ path: 'changes[#0]/field/key', reason: 'KEY_TAKEN', detail: 'source_kind' }] };
  assert.deepEqual(runAddField(dir, args), again);
  assert.equal(runAddField(dir, ['nothing', 'a_b', 'text', '--label-ko', 'k', '--label-en', 'e']).exitCode, 1);
  assert.equal(read('metadata/objects/lead/fields.json'), after);
});
