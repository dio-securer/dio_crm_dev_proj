// The comparison of two metadata versions (F11-5): which files differ, and per file the lines added and removed with a few
// unchanged lines around them. Pure. A very large change is shown as the whole file replaced instead of a line match.
import type { MetadataFile } from '@dio-crm/contracts/metadata';

export type LineOp = '=' | '+' | '-';
export type DiffLine = { op: LineOp; text: string } | { op: 'skip'; count: number };
export interface FileDiff { path: string; change: 'added' | 'removed' | 'changed'; lines: DiffLine[] }

const CONTEXT = 2;
const MAX_CELLS = 4_000_000;

/** The lines of `a` and `b` as kept, removed and added (a longest common subsequence), unchanged runs folded to `skip`. */
export function lineDiff(a: string, b: string): DiffLine[] {
  const x = linesOf(a), y = linesOf(b);
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start++;
  let endX = x.length, endY = y.length;
  while (endX > start && endY > start && x[endX - 1] === y[endY - 1]) { endX--; endY--; }
  const mx = x.slice(start, endX), my = y.slice(start, endY);
  const middle: { op: LineOp; text: string }[] = [];
  if (mx.length * my.length > MAX_CELLS) {
    mx.forEach(text => middle.push({ op: '-', text }));
    my.forEach(text => middle.push({ op: '+', text }));
  } else {
    const n = mx.length, m = my.length, w = m + 1;
    const len = new Uint32Array((n + 1) * w);
    for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) len[i * w + j] = mx[i] === my[j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
    let i = 0, j = 0;
    while (i < n || j < m) {
      if (i < n && j < m && mx[i] === my[j]) { middle.push({ op: '=', text: mx[i] }); i++; j++; }
      // Removed lines come before added ones where both keep the match as long.
      else if (i < n && (j === m || len[(i + 1) * w + j] >= len[i * w + j + 1])) middle.push({ op: '-', text: mx[i++] });
      else middle.push({ op: '+', text: my[j++] });
    }
  }
  const all = [...x.slice(0, start).map(text => ({ op: '=' as const, text })), ...middle, ...x.slice(endX).map(text => ({ op: '=' as const, text }))];
  return fold(all);
}

/** Keeps the changed lines and CONTEXT unchanged lines on each side; longer unchanged runs become one `skip`. */
function fold(lines: { op: LineOp; text: string }[]): DiffLine[] {
  const near = lines.map(() => false);
  lines.forEach((l, i) => { if (l.op !== '=') for (let k = Math.max(0, i - CONTEXT); k <= Math.min(lines.length - 1, i + CONTEXT); k++) near[k] = true; });
  const out: DiffLine[] = [];
  lines.forEach((l, i) => {
    if (near[i]) { out.push(l); return; }
    const last = out[out.length - 1];
    if (last && last.op === 'skip') last.count++; else out.push({ op: 'skip', count: 1 });
  });
  return out;
}

/** Lines of a file; CRLF and LF count the same (a Windows checkout publishes CRLF, the editors write LF). */
const linesOf = (text: string): string[] => text.split(/\r?\n/);
const sameText = (x: string, y: string): boolean => x.replace(/\r\n/g, '\n') === y.replace(/\r\n/g, '\n');

/** The files that differ between version `from` and version `to`, sorted by path; a change of line endings only is none. */
export function diffFiles(from: readonly MetadataFile[], to: readonly MetadataFile[]): FileDiff[] {
  const a = new Map(from.map(f => [f.path, f.content])), b = new Map(to.map(f => [f.path, f.content]));
  const paths = [...new Set([...a.keys(), ...b.keys()])].sort();
  const out: FileDiff[] = [];
  for (const path of paths) {
    const x = a.get(path), y = b.get(path);
    if (x === y || (x !== undefined && y !== undefined && sameText(x, y))) continue;
    if (x === undefined) out.push({ path, change: 'added', lines: fold(linesOf(y!).map(text => ({ op: '+' as const, text }))) });
    else if (y === undefined) out.push({ path, change: 'removed', lines: fold(linesOf(x).map(text => ({ op: '-' as const, text }))) });
    else out.push({ path, change: 'changed', lines: lineDiff(x, y) });
  }
  return out;
}
