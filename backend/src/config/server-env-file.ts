// The server reads its own file backend/.env when it starts, so the owner's PC keeps the connection settings in one
// place instead of setting them in every window. A variable that is already set (and not blank) always wins, the same
// way scripts/meta-db/settings.mjs fills CRM_META_DB_* from this file. The file is never committed (.gitignore).
import fs from 'node:fs';
import path from 'node:path';

/** The KEY=value pairs of a .env text: blank lines and # comments skipped, `export ` and one pair of quotes removed. */
export function parseEnvText(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of String(text ?? '').replace(/^﻿/, '').split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/.exec(line);
    if (!m) continue;
    out[m[1]] = m[2].replace(/^(['"])(.*)\1$/, '$2');
  }
  return out;
}

/** backend/.env: the .env next to nest-cli.json, found by walking up from `start` (src/config or dist/src/config). */
export function findServerEnvFile(start: string = __dirname): string | undefined {
  let dir = path.resolve(start);
  for (;;) {
    if (fs.existsSync(path.join(dir, 'nest-cli.json'))) return path.join(dir, '.env');
    const up = path.dirname(dir);
    if (up === dir) return undefined;
    dir = up;
  }
}

/** Fills the unset (or blank) variables of `env` from the file. Returns the names it filled, never the values. */
export function applyEnvFile(env: NodeJS.ProcessEnv, file: string | undefined): string[] {
  if (!file) return [];
  let text: string;
  try { text = fs.readFileSync(file, 'utf8'); } catch { return []; }
  const filled: string[] = [];
  for (const [key, value] of Object.entries(parseEnvText(text))) {
    if ((env[key] ?? '').trim() !== '') continue;
    env[key] = value;
    filled.push(key);
  }
  return filled;
}
