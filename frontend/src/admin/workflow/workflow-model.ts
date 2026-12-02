// The workflow table editor's data (F4-5, docs/framework/design/F4-flow.md): the map of workflow.json and small pure edits.
// The server checks the map with the load checks (F4-1) before it stages it; nothing here decides what is valid.
export type Condition = Record<string, unknown>;
export interface Transition { from: string; to: string; actionKey: string; guard: Condition }
/** F10-4: the fields shown under the stage bar while a record is in `state`, and a guide text (a term key). */
export interface StateDetail { state: string; keyFields: string[]; guideKey?: string }
export interface Workflow { enabled: boolean; entity: string; startState: string; states: string[]; transitions: Transition[]; stateDetails?: StateDetail[] }
export interface Choice { code?: string; key?: string; label: string }
export interface EditorModel {
  object: string;
  workflow?: Workflow;
  states: { code: string; label: string }[];
  actions: { key: string; label: string }[];
  fields: { key: string; type: string; label: string }[];
  canPublish: boolean;
  /** F6-1: the published version this model was read from (sent back when staging). */
  publishedVersionId?: number;
}

/** A guard that holds whenever the record is in `from`: the default of a new row. */
export const fromGuard = (from: string): Condition => ({ op: 'eq', field: 'status', value: from });

/** The map to edit: the published one, or a new one (off) over every code of the state field. */
export function startingWorkflow(model: EditorModel): Workflow {
  if (model.workflow) return structuredClone(model.workflow);
  const codes = model.states.map(s => s.code);
  return { enabled: false, entity: model.object, startState: codes[0] ?? '', states: codes, transitions: [] };
}

export function addTransition(w: Workflow, actionKey: string): Workflow {
  const from = w.startState, to = w.states.find(s => s !== from) ?? from;
  return { ...w, transitions: [...w.transitions, { from, to, actionKey, guard: fromGuard(from) }] };
}

export function setTransition(w: Workflow, index: number, change: Partial<Transition>): Workflow {
  return { ...w, transitions: w.transitions.map((t, i) => (i === index ? { ...t, ...change } : t)) };
}

export function removeTransition(w: Workflow, index: number): Workflow {
  return { ...w, transitions: w.transitions.filter((_, i) => i !== index) };
}

/** States in or out of the map; the states always keep the order of the code group. */
export function toggleState(w: Workflow, codes: readonly string[], code: string): Workflow {
  const has = w.states.includes(code);
  const next = { ...w, states: codes.filter(c => (c === code ? !has : w.states.includes(c))) };
  return has && w.stateDetails ? withDetails(next, w.stateDetails.filter(d => d.state !== code)) : next;
}

/** At most this many key fields per state (the contract's limit). */
export const MAX_KEY_FIELDS = 8;
export const stateDetailOf = (w: Workflow, state: string): StateDetail => w.stateDetails?.find(d => d.state === state) ?? { state, keyFields: [] };
const withDetails = (w: Workflow, details: StateDetail[]): Workflow => {
  const { stateDetails: _old, ...rest } = w;
  return details.length ? { ...rest, stateDetails: details } : rest;
};

/** A key field in or out of a state's list (added at the end, never past the limit). */
export function toggleKeyField(w: Workflow, state: string, field: string): Workflow {
  const d = stateDetailOf(w, state), has = d.keyFields.includes(field);
  if (!has && d.keyFields.length >= MAX_KEY_FIELDS) return w;
  return setStateDetail(w, { ...d, keyFields: has ? d.keyFields.filter(f => f !== field) : [...d.keyFields, field] });
}

/** Replaces a state's entry; an entry with no key field and no guide is left out. Entries keep the order of the states. */
export function setStateDetail(w: Workflow, detail: StateDetail): Workflow {
  const { guideKey, ...rest } = detail;
  const clean: StateDetail = guideKey ? { ...rest, guideKey } : rest;
  const others = (w.stateDetails ?? []).filter(d => d.state !== detail.state);
  const all = clean.keyFields.length || clean.guideKey ? [...others, clean] : others;
  return withDetails(w, all.sort((a, b) => w.states.indexOf(a.state) - w.states.indexOf(b.state)));
}

export interface Box { state: string; x: number; y: number }
export interface Arrow { from: Box; to: Box; label: string; back: boolean }
export const BOX = { width: 132, height: 36, gapX: 56, gapY: 64 };

/**
 * A read-only picture: states in rows by distance from the start state (unreached ones last), one arrow per pair of states.
 * An arrow to an earlier row is drawn as a back arrow.
 */
export function diagram(w: Workflow, actionLabel: (key: string) => string): { boxes: Box[]; arrows: Arrow[]; width: number; height: number } {
  const level = new Map<string, number>([[w.startState, 0]]);
  for (let grew = true; grew;) {
    grew = false;
    for (const t of w.transitions) if (level.has(t.from) && !level.has(t.to) && w.states.includes(t.to)) { level.set(t.to, level.get(t.from)! + 1); grew = true; }
  }
  const last = Math.max(0, ...level.values()) + 1;
  const rows = new Map<number, string[]>();
  for (const s of w.states) { const l = level.get(s) ?? last; rows.set(l, [...(rows.get(l) ?? []), s]); }
  const boxes: Box[] = [];
  [...rows.keys()].sort((a, b) => a - b).forEach((l, row) => rows.get(l)!.forEach((state, col) =>
    boxes.push({ state, x: 8 + col * (BOX.width + BOX.gapX), y: 8 + row * (BOX.height + BOX.gapY) })));
  const at = new Map(boxes.map(b => [b.state, b]));
  const pairs = new Map<string, Arrow>();
  for (const t of w.transitions) {
    const from = at.get(t.from), to = at.get(t.to);
    if (!from || !to) continue;
    const id = `${t.from}\u0000${t.to}`, label = actionLabel(t.actionKey), old = pairs.get(id);
    pairs.set(id, old ? { ...old, label: old.label.includes(label) ? old.label : `${old.label}, ${label}` } : { from, to, label, back: to.y < from.y || (to.y === from.y && to.x < from.x) });
  }
  const width = Math.max(...boxes.map(b => b.x + BOX.width), 0) + 8, height = Math.max(...boxes.map(b => b.y + BOX.height), 0) + 8;
  return { boxes, arrows: [...pairs.values()], width, height };
}
