// The list as cards on a narrow screen (F10-9, docs/framework/design/F10-lead.md §8-2), the shape of the legacy lead cards:
// an icon, the title (first column), the badge (the workflow state), three more columns, and open / call buttons.
// Drawn next to the table; the style sheet shows one or the other by screen width.
import type { EngineUiModel, RecordData, UiField } from './types';
import { Icon } from './icons';
import { cardOf, phoneOf } from './mobile';
import { DisplayOptions, TEXT, displayValue, textOf } from './text';

export interface RecordCardsProps { model: EngineUiModel; columns: UiField[]; rows: RecordData[]; onOpen: (id: string) => void; display?: DisplayOptions }

export function RecordCards({ model, columns, rows, onOpen, display }: RecordCardsProps) {
  if (rows.length === 0) return null;
  const { title, badge, lines } = cardOf(model, columns);
  const show = (f: UiField | undefined, row: RecordData) => (f ? displayValue(model, f, row.values[f.key], display) : '');
  return (
    <div className="engine-cards" aria-label={textOf(model, TEXT.cards)}>
      {rows.map(row => {
        const phone = phoneOf(model.fields, row.values), name = show(title, row) || `#${row.id}`, state = show(badge, row);
        return (
          <article key={row.id} className="engine-card" data-card-id={row.id}>
            <span className="engine-card-icon"><Icon name="building" size={22} /></span>
            <button type="button" className="engine-card-title" onClick={() => onOpen(row.id)}>{name}</button>
            {state ? <span className="engine-badge" data-badge={badge?.key}>{state}</span> : <span />}
            <dl>{lines.map(c => <div key={c.key} data-field={c.key}><dt><Icon name={c.type === 'date' || c.type === 'datetime' ? 'calendar' : 'user'} size={14} /> {c.label}</dt><dd>{show(c, row) || '—'}</dd></div>)}</dl>
            <div className="engine-card-actions">
              <button type="button" onClick={() => onOpen(row.id)}><Icon name="next" /> {textOf(model, TEXT.open)}</button>
              {phone && <a href={`tel:${phone}`} aria-label={`${name} ${textOf(model, TEXT.call)}`}><Icon name="phone" /> {textOf(model, TEXT.call)}</a>}
            </div>
          </article>
        );
      })}
    </div>
  );
}
