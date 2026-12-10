// F16-4: the child rows of a record as one table (object.json `lines`, e.g. a contract's payment plans): add and remove
// rows, edit the cells, divide an amount over the rows, see the total against the parent's amount, save once. LinesTable
// draws (no loading); LinesPanel loads the child model and rows and saves through the host's optional `saveLines`. The
// server checks every row again and names the row it refuses. Below 600px each row is a card (engine-mobile.css).
import { useCallback, useState } from 'react';
import type { EngineClient, EngineUiModel, FieldValue, LookupQuery, RecordData, UiField } from './types';
import type { UiLines } from '@dio-crm/engine';
import type { InputValue } from './form-values';
import { fromInput, toInput } from './form-values';
import { FieldInput } from './FieldInput';
import { RecordPicker } from './RecordPicker';
import { dividedRows, sumOf } from './lines';
import { DisplayOptions, displayValue, errorText, failureOf, textOf } from './text';
import { useLoad } from './use-load';
import { Pending } from './pending';

const T = { add: 'engine.lines.add', remove: 'engine.lines.remove', save: 'engine.lines.save', saved: 'engine.lines.saved', split: 'engine.lines.split',
  count: 'engine.lines.count', total: 'engine.lines.total', target: 'engine.lines.target', diff: 'engine.lines.diff', empty: 'engine.lines.empty', row: 'engine.lines.row' } as const;
const LIMIT = 100;

export interface LineDraft { id?: string; values: Record<string, InputValue> }
export interface LinesTableProps {
  model: EngineUiModel; child: EngineUiModel; def: UiLines; rows: LineDraft[]; target?: number | null; editable: boolean; busy?: boolean;
  errors?: string[]; saved?: boolean; display?: DisplayOptions; labels?: Record<string, Record<string, string | null>>;
  findRecords?: (object: string, query: LookupQuery) => Promise<{ id: string; name: string | null }[]>;
  /** `dropped`: stored rows the change takes away (the divide tool with fewer rows). */
  onChange(rows: LineDraft[], dropped?: LineDraft[]): void; onRemove(index: number): void; onSave(): void;
}

export function LinesTable({ model, child, def, rows, target, editable, busy, errors = [], saved, display, labels, findRecords, onChange, onRemove, onSave }: LinesTableProps) {
  const t = (k: string) => textOf(model, k);
  const [count, setCount] = useState('');
  const cols = def.columns.map(k => child.fields.find(f => f.key === k)).filter((f): f is UiField => !!f);
  const set = (i: number, key: string, v: InputValue) => onChange(rows.map((r, j) => (j === i ? { ...r, values: { ...r.values, [key]: v } } : r)));
  const blank = (): LineDraft => ({ values: Object.fromEntries(cols.map(f => [f.key, toInput(f, null)])) });
  const amount = def.split?.amount;
  const total = amount ? sumOf(rows.map(r => r.values[amount] ?? '')) : undefined;
  const split = () => {
    const done = amount && typeof target === 'number' ? dividedRows(rows, Number(count), target, amount, blank, LIMIT) : undefined;
    if (done) onChange(done.rows, done.dropped);
  };
  const cell = (f: UiField, r: LineDraft, i: number) => {
    const id = `line-${def.object}-${i}-${f.key}`, value = r.values[f.key] ?? '';
    if (!editable || f.readOnly) return <span>{displayValue(child, f, fromInput(f, value), { ...display, labels })}</span>;
    if (f.type === 'reference' && f.referenceObject && findRecords) {
      return <RecordPicker model={child} id={id} name={f.key} object={f.referenceObject} value={String(value)} disabled={false} required={f.required}
        label={labels?.[f.key]?.[String(value)]} asking={`${child.object.key}.${f.key}`} findRecords={findRecords} onChange={v => set(i, f.key, v)} />;
    }
    return <FieldInput field={f} id={id} value={value} disabled={false} invalid={false} required={f.required} onChange={v => set(i, f.key, v)} />;
  };
  return (
    <section className="engine-section engine-lines" data-engine="lines" data-lines={def.object}>
      <h2>{def.label} <span className="engine-count">{rows.length}</span></h2>
      {rows.length === 0 ? <p className="engine-empty">{t(T.empty)}</p> : (
        <div className="engine-table-wrap"><table className="engine-table engine-lines-table">
          <thead><tr><th>{t(T.row)}</th>{cols.map(f => <th key={f.key}>{f.label}</th>)}{editable && <th />}</tr></thead>
          <tbody>{rows.map((r, i) => (
            <tr key={r.id ?? `new-${i}`} data-line={i}>
              <td data-label={t(T.row)}>{i + 1}</td>
              {cols.map(f => <td key={f.key} data-label={f.label} data-line-field={f.key}>{cell(f, r, i)}</td>)}
              {editable && <td><button type="button" className="engine-link" data-line-remove={i} onClick={() => onRemove(i)}>{t(T.remove)}</button></td>}
            </tr>
          ))}</tbody>
        </table></div>
      )}
      {amount && (
        <p className="engine-lines-sum" data-lines-sum>
          <span>{t(T.total)}: <strong data-lines-total>{total!.toLocaleString()}</strong></span>
          {typeof target === 'number' && <span>{t(T.target)}: <strong>{target.toLocaleString()}</strong></span>}
          {typeof target === 'number' && <span className={total === target ? '' : 'engine-error'}>{t(T.diff)}: <strong data-lines-diff>{(target - total!).toLocaleString()}</strong></span>}
        </p>
      )}
      {errors.length > 0 && <ul className="engine-errors" role="alert" data-lines-errors>{errors.map((e, i) => <li key={i}>{e}</li>)}</ul>}
      {saved && <p className="engine-note" role="status">{t(T.saved)}</p>}
      {editable && (
        <div className="engine-lines-tools">
          <button type="button" className="engine-button" data-line-add disabled={busy || rows.length >= LIMIT} onClick={() => onChange([...rows, blank()])}>{t(T.add)}</button>
          {amount && typeof target === 'number' && <>
            <input type="number" min={1} max={LIMIT} step={1} aria-label={t(T.count)} placeholder={t(T.count)} value={count} onChange={e => setCount(e.target.value)} data-line-count />
            <button type="button" className="engine-button" data-line-split disabled={busy} onClick={split}>{t(T.split)}</button>
          </>}
          <button type="button" className="engine-button engine-primary" data-lines-save disabled={busy} onClick={onSave}>{t(T.save)}</button>
        </div>
      )}
    </section>
  );
}

/** Loads the child model and rows, keeps the draft, saves it; `onSaved` reads the parent again (its totals changed). */
export function LinesPanel({ client, model, record, def, editable, display, onSaved }: { client: EngineClient; model: EngineUiModel; record: RecordData; def: UiLines; editable: boolean; display?: DisplayOptions; onSaved(): void }) {
  const [stamp, setStamp] = useState(0);
  const loaded = useLoad(`${def.object}/${record.id}/${model.locale}/${stamp}`, async () => {
    const child = await client.model(def.object, model.locale);
    return { child, page: await client.list(def.object, { ref: { field: def.via, value: record.id }, limit: LIMIT }) };
  });
  const findRecords = useCallback((object: string, query: LookupQuery) => client.lookup!(object, query).then(r => r.items), [client]);
  return (
    <Pending loaded={loaded} model={model}>
      {() => loaded.state === 'ready' && <LinesDraft key={stamp} client={client} model={model} record={record} def={def} child={loaded.data.child} display={display}
        rows={loaded.data.page.items} labels={loaded.data.page.labels} editable={editable && !!client.saveLines && loaded.data.child.access.edit !== false}
        findRecords={client.lookup ? findRecords : undefined} onSaved={() => { setStamp(s => s + 1); onSaved(); }} />}
    </Pending>
  );
}

function LinesDraft({ client, model, record, def, child, rows: stored, labels, editable, display, findRecords, onSaved }: {
  client: EngineClient; model: EngineUiModel; record: RecordData; def: UiLines; child: EngineUiModel; rows: RecordData[]; labels?: Record<string, Record<string, string | null>>;
  editable: boolean; display?: DisplayOptions; findRecords?: LinesTableProps['findRecords']; onSaved(): void;
}) {
  const fieldOf = (k: string) => child.fields.find(f => f.key === k);
  const byNumber = def.numberField ? [...stored].sort((a, b) => Number(a.values[def.numberField!] ?? 0) - Number(b.values[def.numberField!] ?? 0)) : stored;
  const [rows, setRows] = useState<LineDraft[]>(() => byNumber.map(r => ({ id: r.id, values: Object.fromEntries(def.columns.map(k => [k, fieldOf(k) ? toInput(fieldOf(k)!, r.values[k]) : ''])) })));
  const [removed, setRemoved] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const target = def.split ? record.values[def.split.of] : undefined;
  const remove = (i: number) => { const gone = rows[i]; if (gone?.id) setRemoved(r => [...r, gone.id!]); setRows(rows.filter((_, j) => j !== i)); };
  const save = async () => {
    setBusy(true); setErrors([]);
    // Only the cells the user may write are sent; the server fills the reference to this record and the row numbers.
    const writable = def.columns.filter(k => fieldOf(k) && !fieldOf(k)!.readOnly);
    const body = { removed, rows: rows.map(r => ({ ...(r.id ? { id: r.id } : {}), values: Object.fromEntries(writable.map(k => [k, fromInput(fieldOf(k)!, r.values[k] ?? '')])) as Record<string, FieldValue> })) };
    try { await client.saveLines!(model.object.key, record.id, def.object, body); onSaved(); }
    catch (error) {
      const f = failureOf(error);
      setErrors(f.errors.length ? f.errors.map(e => {
        const where = (e as { row?: number }).row;
        const label = e.field ? fieldOf(e.field)?.label ?? e.field : '';
        return `${where !== undefined ? `${textOf(model, T.row)} ${where + 1}: ` : ''}${label ? `${label} — ` : ''}${errorText(model, e.code)}`;
      }) : [errorText(model, f.code)]);
    } finally { setBusy(false); }
  };
  return <LinesTable model={model} child={child} def={def} rows={rows} target={typeof target === 'number' ? target : null} editable={editable} busy={busy}
    errors={errors} display={display} labels={labels} findRecords={findRecords} onRemove={remove} onSave={save}
    onChange={(next, dropped = []) => { setRows(next); const ids = dropped.flatMap(d => (d.id ? [d.id] : [])); if (ids.length) setRemoved(r => [...r, ...ids]); }} />;
}
