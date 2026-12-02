// Builds the region code groups (F10-2, docs/framework/design/F10-lead.md §3) from the Ministry of the Interior's
// "법정동코드 전체자료" file: region_sido (17, the first two digits) and region_sigungu (the first five digits, under its sido).
// Usage: node scripts/meta-db/build-region-codes.mjs <path to the downloaded file> [--dry-run]
// The file is tab separated: 법정동코드, 법정동명, 폐지여부 (EUC-KR or UTF-8). Rows marked 폐지 are left out. A city that has
// districts (수원시 → 장안구 ...) is offered as its districts only, since an address names the district.
// Writes metadata/codes/region_sido.json, metadata/codes/region_sigungu/NN.json and metadata/terms/<locale>/region.json.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const { canonicalJson, fitsLimits, chunkName } = createRequire(import.meta.url)(path.join(root, 'packages/contracts/dist/metadata'));
// Official romanized names of the provinces; districts have none, so their English label is the Korean name (decision, F10).
const SIDO_EN = {
  11: 'Seoul', 26: 'Busan', 27: 'Daegu', 28: 'Incheon', 29: 'Gwangju', 30: 'Daejeon', 31: 'Ulsan', 36: 'Sejong', 41: 'Gyeonggi-do',
  43: 'Chungcheongbuk-do', 44: 'Chungcheongnam-do', 46: 'Jeollanam-do', 47: 'Gyeongsangbuk-do', 48: 'Gyeongsangnam-do', 50: 'Jeju',
  51: 'Gangwon', 52: 'Jeonbuk',
};

function readRows(file) {
  const bytes = fs.readFileSync(file);
  let text;
  try { text = new TextDecoder('utf-8', { fatal: true }).decode(bytes); } catch { text = new TextDecoder('euc-kr').decode(bytes); }
  return text.split(/\r?\n/).slice(1).map(line => line.split('\t')).filter(c => /^\d{10}$/.test(c[0]?.trim() ?? ''))
    .map(([code, name, state]) => ({ code: code.trim(), name: name.trim(), alive: (state ?? '').trim() !== '폐지' }))
    .filter(r => r.alive);
}

export function regionGroups(rows) {
  const sido = rows.filter(r => r.code.endsWith('00000000')).map(r => ({ code: r.code.slice(0, 2), name: r.name }));
  const sidoName = new Map(sido.map(s => [s.code, s.name]));
  let sgg = rows.filter(r => r.code.endsWith('00000') && !r.code.endsWith('00000000'))
    .map(r => ({ code: r.code.slice(0, 5), parent: r.code.slice(0, 2), name: r.name.slice((sidoName.get(r.code.slice(0, 2)) ?? '').length).trim() || r.name }));
  // A city with districts: its own row (41110 수원시) gives way to the districts (41111 수원시 장안구 ...).
  sgg = sgg.filter(s => !sgg.some(o => o !== s && o.code.slice(0, 4) === s.code.slice(0, 4) && o.code > s.code && o.name.startsWith(s.name + ' ')));
  return { sido, sigungu: sgg.filter(s => sidoName.has(s.parent)) };
}

function chunks(group) {
  const whole = canonicalJson(group);
  if (fitsLimits(whole)) return [[`metadata/codes/${group.key}.json`, whole]];
  const out = [];
  let current = [];
  const flush = () => { if (current.length) out.push([`metadata/codes/${group.key}/${chunkName(out.length + 1)}`, canonicalJson({ ...group, values: current })]); current = []; };
  for (const v of group.values) {
    // Kept below the limits like the field chunks, so a chunk never needs a guard baseline entry.
    const next = canonicalJson({ ...group, values: [...current, v] });
    if (current.length && (next.split('\n').length > 280 || Buffer.byteLength(next) > 14000)) flush();
    current.push(v);
  }
  flush();
  return out;
}

function main() {
  const [file, ...flags] = process.argv.slice(2);
  if (!file) { console.error('usage: build-region-codes.mjs <법정동코드 전체자료 file> [--dry-run]'); process.exit(2); }
  const { sido, sigungu } = regionGroups(readRows(file));
  const value = (prefix, x, order, parent) => ({ active: true, code: x.code, labelKey: `region.${prefix}.${x.code}`, order, ...(parent ? { parent } : {}) });
  const groups = [
    { key: 'region_sido', values: sido.map((s, i) => value('sido', s, i)) },
    { key: 'region_sigungu', parentGroup: 'region_sido', values: sigungu.map((s, i) => value('sigungu', s, i, s.parent)) },
  ];
  const ko = {}, en = {};
  for (const s of sido) { ko[`region.sido.${s.code}`] = s.name; en[`region.sido.${s.code}`] = SIDO_EN[s.code] ?? s.name; }
  for (const s of sigungu) { ko[`region.sigungu.${s.code}`] = s.name; en[`region.sigungu.${s.code}`] = s.name; }
  const files = [...groups.flatMap(chunks), ['metadata/terms/ko-KR/region.json', canonicalJson(ko)], ['metadata/terms/en-US/region.json', canonicalJson(en)]];
  console.log(`sido ${sido.length}, sigungu ${sigungu.length}, files ${files.length}`);
  if (flags.includes('--dry-run')) return;
  fs.rmSync(path.join(root, 'metadata/codes/region_sigungu'), { recursive: true, force: true });
  for (const [p, content] of files) { fs.mkdirSync(path.dirname(path.join(root, p)), { recursive: true }); fs.writeFileSync(path.join(root, p), content); }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
