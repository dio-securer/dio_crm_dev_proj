// F13a: finds the SQL statements written in the service sources, so a test can ask a PostgreSQL engine to parse them
// against the real tables (PREPARE: names, columns and types are checked, nothing runs).
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

export interface SqlLiteral { file: string; line: number; text: string; dynamic: boolean }
const SQLISH = /\b(SELECT|INSERT INTO|UPDATE|DELETE FROM|MERGE INTO)\b[\s\S]*\b(FROM|INTO|SET|VALUES|USING)\b/;

export function sourceFiles(dir: string, skip: RegExp = /\.spec\.ts$/): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...sourceFiles(p, skip));
    else if (name.endsWith('.ts') && !skip.test(name)) out.push(p);
  }
  return out;
}

/**
 * Template literals of one file; `${NAME}` is replaced when NAME is a plain template constant of the same file.
 * With `quoted`, statements in '...' and "..." are read too; one joined to something else with + counts as built at run time.
 */
export function sqlLiterals(file: string, quoted = false): SqlLiteral[] {
  const s = readFileSync(file, 'utf8');
  const found: { at: number; text: string; joined?: boolean }[] = [];
  for (let i = 0; i < s.length; i += 1) {
    if (s.startsWith('//', i)) { const n = s.indexOf('\n', i); i = n < 0 ? s.length : n; continue; }
    if (s.startsWith('/*', i)) { const n = s.indexOf('*/', i); i = n < 0 ? s.length : n + 1; continue; }
    if (s[i] === "'" || s[i] === '"') {
      const q = s[i], at = i;
      i += 1;
      while (i < s.length && s[i] !== q && s[i] !== '\n') i += s[i] === '\\' ? 2 : 1;
      if (quoted) found.push({ at, text: s.slice(at + 1, i).replace(/\\(['"])/g, '$1'), joined: /\+\s*$/.test(s.slice(Math.max(0, at - 20), at)) || /^\s*\+/.test(s.slice(i + 1, i + 20)) });
      continue;
    }
    if (s[i] !== '`') continue;
    let j = i + 1, depth = 0;
    for (; j < s.length; j += 1) {
      if (s[j] === '\\') { j += 1; continue; }
      if (s.startsWith('${', j)) { depth += 1; j += 1; continue; }
      if (s[j] === '}' && depth) depth -= 1;
      else if (s[j] === '`' && depth === 0) break;
    }
    found.push({ at: i, text: s.slice(i + 1, j) });
    i = j;
  }
  const constants = new Map<string, string>();
  for (const m of s.matchAll(/const (\w+)\s*=\s*`/g)) {
    const lit = found.find(f => f.at === m.index! + m[0].length - 1);
    if (lit && !lit.text.includes('${')) constants.set(m[1], lit.text);
  }
  return found.filter(f => SQLISH.test(f.text)).map(f => {
    const text = f.text.replace(/\$\{(\w+)\}/g, (all, name) => constants.get(name) ?? all).replace(/\\`/g, '`').replace(/\\\\/g, '\\');
    return { file, line: s.slice(0, f.at).split('\n').length, text, dynamic: text.includes('${') || f.joined === true };
  });
}
