// The code editor's model (F11-4): a code group's values in order, each with a code, a name in both languages and in use or
// not. A published value keeps its code and is never removed (stored records may hold it); it is renamed, moved or turned
// off. The server checks every change again (code format, removed values, locked groups, the load checks).
import { LOCALES, OPTION_CODE } from '../fields/field-model';
import type { Option } from '../fields/field-model';

export type CodeLock = 'workflow' | 'region' | 'linked';
export interface CodeGroupSummary { key: string; uses: string[]; lock?: CodeLock; count: number; active: number }
export interface CodeIndex { groups: CodeGroupSummary[]; locales: string[]; publishedVersionId: number; canPublish: boolean }
export interface CodeGroupModel extends CodeGroupSummary { values: Option[]; publishedVersionId: number; canPublish: boolean }
export interface CodeChange { group: string; values: Option[] }
export type CodeProblem = 'options' | 'optionCode' | 'label';

const same = (a: readonly Option[], b: readonly Option[]) => a.length === b.length
  && a.every((o, i) => o.code === b[i].code && o.active === b[i].active && LOCALES.every(l => o.labels[l] === b[i].labels[l]));

/** The change list to stage: the group's whole value list when it differs from the published one. */
export const codeChangesOf = (model: CodeGroupModel, values: Option[]): CodeChange[] =>
  same(model.values, values) ? [] : [{ group: model.key, values: values.map(v => ({ ...v, code: v.code.trim(), labels: { ...v.labels } })) }];

/** What keeps the list from being staged, checked again by the server. */
export function codeProblemsOf(values: readonly Option[]): CodeProblem[] {
  const out: CodeProblem[] = [];
  if (!values.length) out.push('options');
  const codes = values.map(v => v.code.trim());
  if (codes.some((c, i) => !OPTION_CODE.test(c) || codes.indexOf(c) !== i)) out.push('optionCode');
  if (values.some(v => LOCALES.some(l => !v.labels[l].trim()))) out.push('label');
  return out;
}
