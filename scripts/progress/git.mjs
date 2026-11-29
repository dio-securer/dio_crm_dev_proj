// Read-only git helpers for the progress dashboard. Nothing here writes to the repository except an optional `git fetch`.
import { execFile } from 'node:child_process';

const ID_PATTERN = /^\[((?:REQ|F\d+)-\d+)\]/;

function run(root, args, timeout = 20000) {
  return new Promise(resolve => {
    const env = { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' };
    execFile('git', args, { cwd: root, env, timeout, maxBuffer: 32 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      resolve({ ok: !error, out: String(stdout).trim(), err: String(stderr || (error && error.message) || '').trim() });
    });
  });
}

export async function gitOut(root, args) {
  const result = await run(root, args);
  return result.ok ? result.out : null;
}

export async function fetchOrigin(root) {
  const result = await run(root, ['fetch', '--prune', '--quiet', 'origin'], 60000);
  return { ok: result.ok, at: new Date().toISOString(), error: result.ok ? null : result.err.slice(0, 300) };
}

export async function resolveBase(root, preferred) {
  for (const ref of [preferred, 'origin/main', 'main']) {
    if (ref && (await gitOut(root, ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]))) return ref;
  }
  return null;
}

/** Splits `[F2-7] title` into its change ID, stage (F2 / REQ) and the rest of the title. */
export function parseSubject(subject) {
  const match = ID_PATTERN.exec(subject);
  if (!match) return { changeId: null, stage: null, title: subject };
  return { changeId: match[1], stage: match[1].split('-')[0], title: subject.slice(match[0].length).trim() };
}

async function commitList(root, args) {
  const out = await gitOut(root, ['log', '--format=%H%x09%cI%x09%an%x09%s', ...args]);
  if (!out) return [];
  return out.split('\n').map(line => {
    const [hash, date, author, ...rest] = line.split('\t');
    const subject = rest.join('\t');
    return { hash, short: hash.slice(0, 7), date, author, subject, ...parseSubject(subject) };
  });
}

export async function workspace(root, base) {
  const [branch, head, status, counts] = await Promise.all([
    gitOut(root, ['rev-parse', '--abbrev-ref', 'HEAD']),
    gitOut(root, ['rev-parse', '--short', 'HEAD']),
    gitOut(root, ['status', '--porcelain']),
    base ? gitOut(root, ['rev-list', '--left-right', '--count', `${base}...HEAD`]) : null,
  ]);
  const [behind, ahead] = (counts || '0\t0').split(/\s+/).map(Number);
  const changed = status ? status.split('\n').filter(Boolean) : [];
  return { branch, head, base, ahead, behind, dirtyCount: changed.length, dirtyFiles: changed.slice(0, 20) };
}

/** Commits on the base branch, grouped by change ID. */
export async function mergedCommits(root, base, limit = 3000) {
  return base ? commitList(root, [`-${limit}`, base]) : [];
}

export async function recentCommits(root, limit = 15) {
  return commitList(root, [`-${limit}`, '--all']);
}

/** Branches (local and origin) that have commits the base branch does not have: the work that is open right now. */
export async function openBranches(root, base) {
  if (!base) return [];
  const out = await gitOut(root, ['for-each-ref', '--format=%(refname)\t%(refname:short)', 'refs/heads', 'refs/remotes/origin']);
  if (!out) return [];
  const seen = new Map();
  for (const line of out.split('\n')) {
    const [full, short] = line.split('\t');
    if (full.endsWith('/HEAD')) continue;
    const name = short.replace(/^origin\//, '');
    if (name === base.replace(/^origin\//, '')) continue;
    const commits = await commitList(root, [`${base}..${full}`]);
    if (commits.length === 0) continue;
    const entry = seen.get(name) || { name, local: false, remote: false, commits: [] };
    if (full.startsWith('refs/heads/')) entry.local = true; else entry.remote = true;
    if (commits.length > entry.commits.length) entry.commits = commits;
    seen.set(name, entry);
  }
  return [...seen.values()]
    .map(entry => ({ ...entry, last: entry.commits[0], count: entry.commits.length, commits: entry.commits.slice(0, 10) }))
    .sort((a, b) => String(b.last.date).localeCompare(String(a.last.date)));
}

export async function fileAt(root, ref, path) {
  return ref ? gitOut(root, ['show', `${ref}:${path}`]) : null;
}
