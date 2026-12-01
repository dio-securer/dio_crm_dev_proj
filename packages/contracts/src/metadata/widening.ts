// The identity of one widening of access (D05 row rule, D07 org chart, D08 role grant, D09 approval removed): the file it is declared for and
// the exact value that widens. The guard's P6 declaration (guard-raises.json) and the acknowledgement a publish takes
// use this same identity, so what a person approved in review is what a publish can be told to accept.
// D09 (F5-1) has the identity here; the guard P6 (scripts/guard) does not yet build a declaration for it.
import { sortKeys } from './canonical';
import type { Issue } from './issues';
import { ROOT } from './layout';
import type { MetadataBundle } from './schemas';

export interface Widening { file: string; to: Record<string, string> }

const WIDENED = /^objects\[([a-z][a-z0-9_]*)\]\/access\/rules\[#(\d+)\]$/;
const SAFE = /^[A-Za-z0-9._-]+$/;
const GAINED = /^[A-Za-z0-9._:*-]+$/;
const FILE = /^metadata\/(objects\/[a-z][a-z0-9_]*\/(access|approval)\.json|security\/org\/[a-z][a-z0-9_]*\.json|security\/profiles\.json)$/;
const texts = (list: unknown, pattern: RegExp): list is string[] =>
  Array.isArray(list) && list.length > 0 && list.every(text => typeof text === 'string' && pattern.test(text));

/** The widening one issue stands for; null for every issue that is not a widening or cannot be named exactly. */
export function wideningOf(issue: Issue, head: MetadataBundle): Widening | null {
  if (issue.severity !== 'error') return null;
  if (issue.code === 'D05_ACCESS_WIDENED') {
    const hit = WIDENED.exec(issue.path);
    const rule = hit ? head.objects.find(ob => ob.object.key === hit[1])?.access?.rules[Number(hit[2])] : undefined;
    if (!hit || !rule || Object.values(rule).some(v => typeof v !== 'string')) return null;
    return { file: `${ROOT}objects/${hit[1]}/access.json`, to: { ...(rule as Record<string, string>) } };
  }
  const data = issue.data;
  if (issue.code === 'D09_APPROVAL_REMOVED') {
    if (!data || [data.entity, data.action, data.policy].some(v => typeof v !== 'string' || !SAFE.test(v))) return null;
    if (!/^[a-z][a-z0-9_]*$/.test(data.entity as string)) return null;
    return { file: `${ROOT}objects/${data.entity}/approval.json`, to: { kind: 'approval-removed', action: data.action as string, policy: data.policy as string } };
  }
  if (!data || !texts(data.gained, GAINED)) return null;
  const gained = data.gained.join(', ');
  if (issue.code === 'D07_ORG_WIDENED') {
    if (typeof data.chart !== 'string' || !/^[a-z][a-z0-9_]*$/.test(data.chart) || !Number.isInteger(data.companyId)) return null;
    if (typeof data.user !== 'string' || !SAFE.test(data.user)) return null;
    return { file: `${ROOT}security/org/${data.chart}.json`, to: { kind: 'org-widened', companyId: String(data.companyId), user: data.user, gained } };
  }
  if (issue.code !== 'D08_GRANT_WIDENED' || typeof data.role !== 'string' || !(data.role === '*' || SAFE.test(data.role))) return null;
  return { file: `${ROOT}security/profiles.json`, to: { kind: 'grant-widened', role: data.role, gained } };
}

/** One text per widening; two widenings are the same only when this text is the same, character for character. */
export const wideningKey = (w: Widening): string => JSON.stringify(sortKeys({ file: w.file, to: w.to }));

/** Reads a list of widenings from untrusted input. Anything but exactly `{ file, to }` with text values is refused (null). */
export function parseWidenings(raw: unknown): Widening[] | null {
  if (!Array.isArray(raw) || raw.length > 200) return null;
  const out: Widening[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
    const keys = Object.keys(item).sort();
    const { file, to } = item as { file?: unknown; to?: unknown };
    if (keys.length !== 2 || keys[0] !== 'file' || keys[1] !== 'to' || typeof file !== 'string' || !FILE.test(file)) return null;
    if (!to || typeof to !== 'object' || Array.isArray(to)) return null;
    const entries = Object.entries(to as Record<string, unknown>);
    if (entries.length === 0 || entries.length > 10) return null;
    if (entries.some(([k, v]) => !/^[A-Za-z][A-Za-z0-9]*$/.test(k) || typeof v !== 'string' || v.length === 0 || v.length > 5000)) return null;
    out.push({ file, to: Object.fromEntries(entries) as Record<string, string> });
  }
  return out;
}
