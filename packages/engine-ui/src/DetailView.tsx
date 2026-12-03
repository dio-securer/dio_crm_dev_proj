// The generic detail screen (F2-5): the `detail` screen's tabs, sections and visible fields, read-only.
// F10-9: on a narrow screen it takes the shape of the legacy lead detail (docs/framework/design/F10-lead.md §8-2): a top
// bar (back, more), the header as a card (badge, owner, phone), call / edit shortcuts, and section tabs (summary with the
// stage bar and the basic information, details, related). The style sheet shows those parts only below 600px.
import { ReactNode, useState } from 'react';
import type { EngineUiModel, Navigate, RecordData, UiField } from './types';
import { detailScreen, placeScreen } from './layout';
import { Icon } from './icons';
import { badgeOf, basicOf, ownerOf, phoneOf } from './mobile';
import { DisplayOptions, TEXT, displayValue, textOf } from './text';

export interface DetailViewProps {
  model: EngineUiModel; record: RecordData; navigate: Navigate; display?: DisplayOptions;
  /** The tab shown first (default: the first tab). */
  initialTab?: string;
  /** F5-5: false hides the edit button (a record locked by an open approval request). Default true. */
  editable?: boolean;
  /** F11: given, a delete button asks once more, then calls it; `deleteError` is shown under the header. */
  onDelete?: () => void;
  deleteError?: string;
  /** Related lists, rendered under the fields. */
  children?: ReactNode;
  /** F10-4: shown above the tabs (the stage bar). */
  top?: ReactNode;
  /** F11-3: the narrow-screen summary's preview of a related list (its title and cards); "open" goes to the related view. */
  preview?: { title: string; body: ReactNode };
  /** F11-3: narrow-screen shortcuts (e.g. an action that adds a record to the previewed list); each also shows the related view. */
  quick?: { key: string; label: string; onClick: () => void }[];
}

export type MobileView = 'summary' | 'info' | 'related';
const VIEWS: { key: MobileView; text: string }[] = [{ key: 'summary', text: TEXT.summary }, { key: 'info', text: TEXT.info }, { key: 'related', text: TEXT.related }];

export function DetailView({ model, record, navigate, display: given, initialTab, editable = true, onDelete, deleteError, children, top, preview, quick = [] }: DetailViewProps) {
  const [asking, setAsking] = useState(false);
  // F11-2: reference values read as the names of the records they point at.
  const display: DisplayOptions = { ...given, labels: record.labels };
  const screen = detailScreen(model);
  const tabs = screen ? placeScreen(model, screen) : [];
  const [chosen, setChosen] = useState(initialTab);
  const [view, setView] = useState<MobileView>('summary');
  const [more, setMore] = useState(false);
  const active = tabs.find(t => t.id === chosen) ?? tabs[0];
  const titleField = tabs[0]?.sections[0]?.fields[0];
  const title = (titleField && displayValue(model, titleField.field, record.values[titleField.field.key], display)) || `${model.object.label} #${record.id}`;
  const shown = (key: string) => displayValue(model, model.fields.find(f => f.key === key), record.values[key], display);
  const badge = badgeOf(model, []), owner = ownerOf(tabs), phone = phoneOf(tabs.flatMap(t => t.sections).flatMap(s => s.fields).map(f => f.field), record.values);
  const basic = basicOf(tabs, record.values, [titleField?.field.key ?? '', badge?.key ?? '']);
  const edit = () => navigate({ mode: 'edit', id: record.id });
  // A reference to a record the user can read opens it (F11-2).
  const refLink = (field: UiField, r: RecordData) => {
    const v = r.values[field.key], name = v === null || v === undefined || !field.referenceObject ? undefined : r.labels?.[field.key]?.[String(v)];
    if (typeof name !== 'string') return undefined;
    return <button type="button" className="engine-link" data-ref-link={field.key} onClick={() => navigate({ mode: 'detail', id: String(v) }, field.referenceObject)}>{name || `#${v}`}</button>;
  };
  return (
    <section className="engine-page engine-detail" data-engine="detail" data-object={model.object.key} data-record-id={record.id} data-mobile-view={view}>
      <div className="engine-m-top">
        <strong>{model.object.label}</strong>
        <button type="button" className="engine-m-more" aria-expanded={more} aria-label={textOf(model, TEXT.more)} onClick={() => setMore(!more)}><Icon name="more" size={20} /></button>
        <button type="button" className="engine-m-back" onClick={() => navigate({ mode: 'list' })}><Icon name="back" size={19} />{textOf(model, TEXT.back)}</button>
      </div>
      <header className="engine-header">
        <div>
          <span className="engine-m-icon"><Icon name="building" size={23} /></span>
          <p className="engine-kicker">{model.object.label}</p>
          <h1>{title}</h1>
          {owner && <p className="engine-m-owner">{owner.label}: {shown(owner.key) || '—'}</p>}
          {badge && shown(badge.key) && <p className="engine-badge engine-m-badge">{shown(badge.key)}</p>}
          {phone && <p className="engine-m-facts"><Icon name="phone" size={14} />{phone}</p>}
        </div>
        <div className={`engine-actions${more ? ' engine-m-open' : ''}`}>
          <button type="button" className="engine-button engine-m-hide" onClick={() => navigate({ mode: 'list' })}>{textOf(model, TEXT.back)}</button>
          {editable && onDelete && !asking && <button type="button" className="engine-button" data-delete onClick={() => setAsking(true)}>{textOf(model, TEXT.delete)}</button>}
          {editable && <button type="button" className="engine-button engine-primary" data-edit onClick={edit}>{textOf(model, TEXT.edit)}</button>}
        </div>
      </header>
      {asking && onDelete && (
        <div className="engine-confirm" role="alertdialog" data-delete-confirm>
          <p>{textOf(model, TEXT.deleteConfirm)}</p>
          <button type="button" className="engine-button" onClick={() => setAsking(false)}>{textOf(model, TEXT.cancel)}</button>
          <button type="button" className="engine-button engine-danger" data-delete-yes onClick={() => { setAsking(false); onDelete(); }}>{textOf(model, TEXT.deleteYes)}</button>
        </div>
      )}
      {deleteError && <p className="engine-error" role="alert" data-delete-error>{deleteError}</p>}
      <nav className="engine-m-quick" aria-label={textOf(model, TEXT.quick)}>
        {phone && <a href={`tel:${phone}`}><Icon name="phone" size={18} />{textOf(model, TEXT.callNow)}</a>}
        {editable && <button type="button" onClick={edit}><Icon name="edit" size={18} />{textOf(model, TEXT.editInfo)}</button>}
        {quick.map(q => <button key={q.key} type="button" data-quick={q.key} onClick={() => { q.onClick(); setView('related'); }}><Icon name="edit" size={18} />{q.label}</button>)}
        <button type="button" onClick={() => setView('related')}><Icon name="link" size={18} />{textOf(model, TEXT.related)}</button>
      </nav>
      <nav className="engine-m-tabs" aria-label={textOf(model, TEXT.sections)}>
        {VIEWS.map(v => <button key={v.key} type="button" data-mobile-tab={v.key} aria-pressed={view === v.key} onClick={() => setView(v.key)}>{textOf(model, v.text)}</button>)}
      </nav>
      <div className="engine-m-summary">
        {top}
        {basic.length > 0 && (
          <section className="engine-m-basic" data-basic>
            <div className="engine-m-heading"><h3>{textOf(model, TEXT.basic)}</h3><button type="button" onClick={() => setView('info')}>{textOf(model, TEXT.open)} ›</button></div>
            <dl>{basic.map(b => <div key={b.field.key} data-basic-field={b.field.key}><dt>{b.label}</dt><dd>{displayValue(model, b.field, record.values[b.field.key], display)}</dd></div>)}</dl>
          </section>
        )}
        {preview && (
          <section className="engine-m-basic engine-m-recent" data-preview>
            <div className="engine-m-heading"><h3>{preview.title}</h3><button type="button" onClick={() => setView('related')}>{textOf(model, TEXT.open)} ›</button></div>
            {preview.body}
          </section>
        )}
      </div>
      <div className="engine-m-info">
        {tabs.length > 1 && (
          <div className="engine-tabs" role="tablist">
            {tabs.map(t => <button key={t.id} type="button" role="tab" id={`engine-tab-${t.id}`} aria-selected={t.id === active?.id} className="engine-tab" onClick={() => setChosen(t.id)}>{t.label}</button>)}
          </div>
        )}
        {active && (
          <div role="tabpanel" aria-labelledby={tabs.length > 1 ? `engine-tab-${active.id}` : undefined} data-tab={active.id}>
            {active.sections.map(section => (
              <section key={section.id} className="engine-section" data-section={section.id}>
                <h2>{section.title}</h2>
                <dl className="engine-grid" style={{ gridTemplateColumns: `repeat(${section.columns}, minmax(0, 1fr))` }}>
                  {section.fields.map(({ screen: placed, field }) => (
                    <div key={field.key} className="engine-cell" data-field={field.key}>
                      <dt>{placed.label}</dt>
                      <dd>{refLink(field, record) ?? displayValue(model, field, record.values[field.key], display)}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ))}
          </div>
        )}
      </div>
      <div className="engine-m-related">{children}</div>
    </section>
  );
}
