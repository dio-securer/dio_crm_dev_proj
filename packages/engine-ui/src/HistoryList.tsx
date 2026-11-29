// The change history of a record (F3-5): one row per changed field, newest first. Field and code labels come from the
// model; a field the model no longer has is shown by its key. The lead's exclusion history is read here.
import type { EngineUiModel, RecordChange } from './types';
import { DisplayOptions, TEXT, displayValue, textOf } from './text';

export interface HistoryListProps { model: EngineUiModel; changes: RecordChange[]; display?: DisplayOptions }

export function HistoryList({ model, changes, display }: HistoryListProps) {
  const t = (key: string) => textOf(model, key);
  const show = (c: RecordChange, v: RecordChange['to']) => {
    const field = model.fields.find(f => f.key === c.field);
    return field ? displayValue(model, field, v, display) : v === null ? '' : String(v);
  };
  const rows = [...changes].reverse();
  return (
    <section className="engine-section engine-history" data-engine="history">
      <h2>{t(TEXT.history)} <span className="engine-count">{changes.length}</span></h2>
      {rows.length === 0 ? <p className="engine-empty">{t(TEXT.historyEmpty)}</p> : (
        <div className="engine-table-wrap">
          <table className="engine-table">
            <thead><tr>{[TEXT.historyAt, TEXT.historyBy, TEXT.historyField, TEXT.historyFrom, TEXT.historyTo].map(k => <th key={k} scope="col">{t(k)}</th>)}</tr></thead>
            <tbody>
              {rows.map((c, i) => (
                <tr key={i} data-field={c.field}>
                  <td>{c.at.replace('T', ' ').slice(0, 16)}</td><td>{c.by}</td>
                  <td>{model.fields.find(f => f.key === c.field)?.label ?? c.field}</td>
                  <td data-change="from">{show(c, c.from)}</td><td data-change="to">{show(c, c.to)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
