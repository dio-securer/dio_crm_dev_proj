// `crm new-object` and `crm add-field`: their arguments. Both write since F8-4 / F14-2 (add-field.mjs, new-object.mjs).
// NOT_IMPLEMENTED_EXIT stays for a command that only checks its arguments.

export const NOT_IMPLEMENTED_EXIT = 3;
/** Object and field names: lower_snake_case, starts with a letter, 2 to 40 characters. Example: `visit_plan`. */
export const NAME_PATTERN = /^[a-z][a-z0-9_]{1,39}$/;
/** The field types a field can be added with: the field editor's (EDITABLE_TYPES in packages/engine/src/versions/field-edit-input.ts). */
export const FIELD_TYPES = Object.freeze(['text', 'integer', 'decimal', 'date', 'datetime', 'boolean', 'enum']);

const nameError = (label, value) => (NAME_PATTERN.test(value ?? '')
  ? null
  : `${label} "${value ?? ''}" 이 잘못되었습니다. 영어 소문자로 시작하고 소문자·숫자·밑줄(_)만 쓰며 2~40자입니다. 예: visit_plan`);

/** Returns { ok: false, error } for bad arguments, otherwise { ok: true, plan } describing what the command does. */
export function planNewObject(args) {
  if (args.length !== 1) return { ok: false, error: '사용법: crm new-object <이름>' };
  const error = nameError('개체 이름', args[0]);
  return error ? { ok: false, error } : { ok: true, plan: { command: 'new-object', object: args[0] } };
}

export function planAddField(args) {
  if (args.length !== 3) return { ok: false, error: `사용법: crm add-field <개체> <필드> <종류> --label-ko <이름> --label-en <이름> ...  (종류: ${FIELD_TYPES.join(', ')})` };
  const [object, field, type] = args;
  const error = nameError('개체 이름', object) ?? nameError('필드 이름', field)
    ?? (FIELD_TYPES.includes(type) ? null : `필드 종류 "${type}" 를 모릅니다. 쓸 수 있는 종류: ${FIELD_TYPES.join(', ')}`);
  return error ? { ok: false, error } : { ok: true, plan: { command: 'add-field', object, field, type } };
}

export const notImplementedMessage = plan => `인자는 올바릅니다 (${Object.values(plan).join(' ')}). 이 명령은 아직 구현하지 않았습니다. 지금은 아무 파일도 만들지 않습니다.`;
