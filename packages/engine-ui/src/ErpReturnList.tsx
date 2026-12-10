// F15-6: the ERP's return slips of a record (an account), read-only, beside the CRM's own return records. Shown when the
// host can read them and the settings name the section (`<object>.text.erp.title`); the server answers an empty list where
// the company's `return_erp_rows` is off. "Add a note" opens the CRM record that carries comments and files for a slip.
import { useState } from 'react';
import type { EngineClient, EngineUiModel, ErpSlip, ErpSlipLine, Navigate } from './types';
import { errorText, failureOf, textOf } from './text';
import { useLoad } from './use-load';

const key = (model: EngineUiModel, name: string) => `${model.object.key}.text.erp.${name}`;
export const showErpReturns = (client: Pick<EngineClient, 'erpReturns'>, model: EngineUiModel): boolean =>
  Boolean(client.erpReturns && model.texts[key(model, 'title')]);

export interface ErpReturnListProps {
  model: EngineUiModel; slips: ErpSlip[]; noCode?: boolean; open?: string; lines?: ErpSlipLine[]; error?: string;
  onOpen(movNo: string): void; onNote(slip: ErpSlip): void;
}

export function ErpReturnList({ model, slips, noCode, open, lines, error, onOpen, onNote }: ErpReturnListProps) {
  const t = (name: string) => textOf(model, key(model, name));
  return (
    <section className="engine-section engine-erp-returns" data-engine="erp-returns">
      <h2>{t('title')} <span className="engine-count">{slips.length}</span></h2>
      {error && <p className="engine-errors" role="alert">{error}</p>}
      {noCode ? <p className="engine-empty">{t('noCode')}</p> : slips.length === 0 ? <p className="engine-empty">{t('empty')}</p> : (
        <table className="engine-table">
          <thead><tr><th>{t('date')}</th><th>{t('kind')}</th><th>{t('pay')}</th><th>{t('lines')}</th><th>{t('quantity')}</th><th>{t('amount')}</th><th /></tr></thead>
          <tbody>
            {slips.map(s => [
              <tr key={s.movNo} data-erp-slip={s.movNo}>
                <td><button type="button" className="engine-link" onClick={() => onOpen(s.movNo)}>{s.outDate ?? s.movNo}</button> <span className="engine-badge">{t('badge')}</span></td>
                <td>{s.kindName}</td><td>{s.payName}</td><td>{s.lines}</td><td>{s.quantity}</td><td>{s.amount} {s.currency ?? ''}</td>
                <td><button type="button" className="engine-link" data-erp-note={s.movNo} onClick={() => onNote(s)}>{t(s.recordId ? 'open' : 'note')}</button></td>
              </tr>,
              open === s.movNo && lines ? (
                <tr key={`${s.movNo}-lines`} data-erp-lines={s.movNo}><td colSpan={7}>
                  <ul className="engine-erp-lines">{lines.map(l => <li key={l.seq}>{[l.itemName, l.model, l.itemCode].filter(Boolean).join(' · ')} — {l.quantity} / {l.amount}</li>)}</ul>
                </td></tr>
              ) : null,
            ])}
          </tbody>
        </table>
      )}
    </section>
  );
}

export function ErpReturnPanel({ client, model, id, navigate }: { client: EngineClient; model: EngineUiModel; id: string; navigate: Navigate }) {
  const object = model.object.key;
  const loaded = useLoad(`erp-returns/${object}/${id}`, () => client.erpReturns!(object, id));
  const [open, setOpen] = useState<string>(), [lines, setLines] = useState<ErpSlipLine[]>(), [error, setError] = useState<string>();
  if (loaded.state !== 'ready' || !loaded.data || !loaded.data.enabled) return null;
  const fail = (e: unknown) => setError(errorText(model, failureOf(e).code));
  return (
    <ErpReturnList model={model} slips={loaded.data.items} noCode={!loaded.data.erpCode} open={open} lines={lines} error={error}
      onOpen={movNo => {
        if (open === movNo) { setOpen(undefined); return; }
        setOpen(movNo); setLines(undefined);
        client.erpReturnLines?.(object, id, movNo).then(r => setLines(r.items)).catch(fail);
      }}
      onNote={slip => {
        if (!client.linkErpReturn) return;
        client.linkErpReturn(object, id, slip.movNo).then(r => navigate({ mode: 'detail', id: r.id }, r.object)).catch(fail);
      }} />
  );
}
