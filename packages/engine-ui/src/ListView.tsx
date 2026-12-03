// The generic list (F2-5): one list view of the object as a table. Columns, labels and code labels come from the model.
import type { CountsPage, EngineUiModel, ListPage, Navigate, RecordData, UiField, UserHit } from './types';
import { OwnerChange } from './OwnerChange';
import { Icon } from './icons';
import { RecordCards } from './RecordCards';
import { columnsOf, viewOf } from './layout';
import { DisplayOptions, TEXT, displayValue, textOf } from './text';

export interface RecordTableProps {
  model: EngineUiModel; columns: UiField[]; rows: RecordData[]; onOpen: (id: string) => void; emptyText: string; caption: string; display?: DisplayOptions;
  /** F10-5: rows picked for a change of many records; a first column of check boxes when given. */
  selected?: ReadonlySet<string>; onToggle?: (id: string) => void;
}
/** Rows as a table. The first column opens the record; an empty first cell still shows the id so the row can be opened. */
export function RecordTable({ model, columns, rows, onOpen, emptyText, caption, display, selected, onToggle }: RecordTableProps) {
  if (rows.length === 0) return <p className="engine-empty">{emptyText}</p>;
  return (
    <div className="engine-table-wrap">
      <table className="engine-table">
        <caption className="engine-sr">{caption}</caption>
        <thead><tr>{onToggle && <th scope="col" className="engine-pick"><span className="engine-sr">{textOf(model, TEXT.pick)}</span></th>}{columns.map(c => <th key={c.key} scope="col" data-field={c.key}>{c.label}</th>)}</tr></thead>
        <tbody>
          {rows.map(row => (
            <tr key={row.id} data-record-id={row.id}>
              {onToggle && <td className="engine-pick"><input type="checkbox" aria-label={textOf(model, TEXT.pick)} checked={selected?.has(row.id) ?? false} onChange={() => onToggle(row.id)} /></td>}
              {columns.map((c, i) => {
                const text = displayValue(model, c, row.values[c.key], display);
                return <td key={c.key} data-field={c.key}>{i === 0 ? <button type="button" className="engine-link" onClick={() => onOpen(row.id)}>{text || `#${row.id}`}</button> : text}</td>;
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** F10-5: what the screen gives the list for an owner change of picked rows; the picked rows live in the screen (no hooks here). */
export interface OwnerChangeHost {
  findUsers: (text: string) => Promise<UserHit[]>; change: (ids: string[], owner: string) => Promise<unknown>; onDone: () => void;
  picked: ReadonlySet<string>; toggle: (id: string) => void;
}
export interface ListViewProps { model: EngineUiModel; viewKey?: string; page: ListPage; navigate: Navigate; display?: DisplayOptions; search?: string; counts?: { field: UiField; page: CountsPage }; ownerChange?: OwnerChangeHost }
/** Rows per code of one enum field (F3-4), labelled from the model. */
function Counts({ model, field, page, display }: { model: EngineUiModel; field: UiField; page: CountsPage; display?: DisplayOptions }) {
  return (
    <ul className="engine-counts" data-field={field.key}>
      <li data-count="total">{textOf(model, TEXT.total)} {page.total}</li>
      {page.counts.map(c => <li key={String(c.value)} data-count={String(c.value)}>{displayValue(model, field, c.value, display) || '-'} {c.count}</li>)}
    </ul>
  );
}
/** The list with the typed search text (F3-4); an empty text clears the search. Uncontrolled: the screen needs no state. */
export function searchFrom(form: { elements: { namedItem(name: string): unknown } }, view: string | undefined, navigate: Navigate) {
  const input = form.elements.namedItem('search') as { value?: unknown } | null;
  const text = typeof input?.value === 'string' ? input.value.trim().slice(0, 100) : '';
  navigate({ mode: 'list', ...(view ? { view } : {}), ...(text ? { search: text } : {}) });
}
export function ListView({ model, viewKey, page, navigate, display: given, search, counts, ownerChange }: ListViewProps) {
  // F11-2: reference columns read as the names of the records the page points at.
  const display: DisplayOptions = { ...given, labels: page.labels };
  const owners = model.access.ownerChange && ownerChange ? ownerChange : undefined;
  const view = viewOf(model, viewKey);
  const columns = columnsOf(model, view);
  const pageNumber = Math.floor(page.offset / Math.max(1, page.limit)) + 1;
  const go = (offset: number) => navigate({ mode: 'list', view: view?.key, offset, ...(search ? { search } : {}) });
  return (
    <section className="engine-page" data-engine="list" data-object={model.object.key}>
      <header className="engine-header">
        <div><p className="engine-kicker">{model.object.label}</p><h1>{model.object.pluralLabel}</h1></div>
        <div className="engine-actions">
          {model.listViews.length > 1 && (
            <div className="engine-m-views" role="group" aria-label={textOf(model, TEXT.view)}>
              {model.listViews.map(v => <button key={v.key} type="button" aria-pressed={v.key === view?.key} onClick={() => navigate({ mode: 'list', view: v.key })}>{v.label}</button>)}
            </div>
          )}
          {model.listViews.length > 1 && (
            <label className="engine-inline">
              <span>{textOf(model, TEXT.view)}</span>
              <select value={view?.key ?? ''} onChange={e => navigate({ mode: 'list', view: e.target.value })}>
                {model.listViews.map(v => <option key={v.key} value={v.key}>{v.label}</option>)}
              </select>
            </label>
          )}
          <form className="engine-inline" role="search" onSubmit={e => { e.preventDefault(); searchFrom(e.currentTarget, view?.key, navigate); }}>
            <span className="engine-m-search" aria-hidden="true"><Icon name="search" size={18} /></span>
            <input type="search" name="search" aria-label={textOf(model, TEXT.search)} placeholder={textOf(model, TEXT.search)} defaultValue={search ?? ''} maxLength={100} />
            <button type="submit" className="engine-button">{textOf(model, TEXT.searchGo)}</button>
          </form>
          {model.access.create && <button type="button" className="engine-button engine-primary" onClick={() => navigate({ mode: 'create' })}>{textOf(model, TEXT.create)}</button>}
        </div>
      </header>
      {counts && <Counts model={model} field={counts.field} page={counts.page} display={display} />}
      {owners && owners.picked.size > 0 && <OwnerChange model={model} selected={[...owners.picked]} findUsers={owners.findUsers} change={owners.change} onDone={owners.onDone} />}
      <RecordTable model={model} columns={columns} rows={page.items} onOpen={id => navigate({ mode: 'detail', id })}
        emptyText={textOf(model, TEXT.empty)} caption={view?.label ?? model.object.pluralLabel} display={display} selected={owners?.picked} onToggle={owners?.toggle} />
      <RecordCards model={model} columns={columns} rows={page.items} onOpen={id => navigate({ mode: 'detail', id })} display={display} />
      <footer className="engine-pager">
        <button type="button" className="engine-button" disabled={page.offset <= 0} onClick={() => go(Math.max(0, page.offset - page.limit))}>{textOf(model, TEXT.prev)}</button>
        <span>{textOf(model, TEXT.page)} {pageNumber}</span>
        <button type="button" className="engine-button" disabled={page.items.length < page.limit} onClick={() => go(page.offset + page.limit)}>{textOf(model, TEXT.next)}</button>
      </footer>
    </section>
  );
}
