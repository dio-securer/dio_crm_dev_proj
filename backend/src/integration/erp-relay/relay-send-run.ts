// F13b-5: one send pass. For each request object (account, contract with its payment plan, order) whose interface the
// three switches turn on (planSend): in each ERP company, the waiting records are prepared in the CRM, written to 158 one
// request a transaction, and marked sent; then the answers of the earlier sends are read back from 158 and written on
// the records. With the switches off the pass is a preview: the same preparation runs in a CRM transaction that is rolled
// back, so it counts what would go and what would be refused without changing anything. Failures are kept by their code.
import { ANSWER_COLUMNS, NEXT_NUMBER, SEND_OBJECTS, accountAnswer, contractAnswer, orderAnswer, planSend } from '@dio-crm/engine';
import type { Answer, AnswerRow, SendAction, SendObjectDef, SendSettings, SendSwitches } from '@dio-crm/engine';
import type { MetaTransactional } from '../../database/crm-meta-version-store';
import { applyAnswer, markSent, markWriteFailed, prepareSends, sendCompanies, sendModel, sentKeys } from '../../database/crm-erp-send-store';
import type { SendModel, SendPublished } from '../../database/crm-erp-send-store';
import type { RelayWriter } from './relay-write.tsql';

export type Writer = Pick<RelayWriter, 'writeRequest' | 'answers'>;
export interface SendCount {
  object: string; code: string; action: SendAction; companyId: number | null;
  ready: number; refused: number; written: number; already: number; failed: number; answered: number; failures: string[];
}
class Preview extends Error { constructor(readonly value: { ready: number; refused: number }) { super('preview'); } }

const codeOf = (e: unknown) => {
  const err = e as { code?: unknown; number?: unknown };
  if (typeof err.number === 'number' && Number.isSafeInteger(err.number)) return `SQL${err.number}`;
  return typeof err.code === 'string' && /^[A-Z][A-Z0-9_]{0,63}$/.test(err.code) ? err.code : 'WRITE_FAILED';
};
const answerOf = (def: SendObjectDef, rows: AnswerRow[]): Answer | undefined =>
  def.object === 'order' ? orderAnswer(rows) : def.object === 'contract' ? contractAnswer(rows[0]) : accountAnswer(rows[0]);

/** The answers to the sends of one object: 500 keys a read. */
async function readAnswers(writer: Writer, crm: MetaTransactional, cur: SendModel, def: SendObjectDef, now: () => Date): Promise<number> {
  let answered = 0;
  const sends = await crm.transaction(q => sentKeys(q, def));
  for (let i = 0; i < sends.length; i += 500) {
    const part = sends.slice(i, i + 500);
    const rows = await writer.answers(def.table, part.map(s => s.uKey), ANSWER_COLUMNS[def.object]);
    for (const s of part) {
      const a = answerOf(def, rows.filter(r => r.U_Key === s.uKey));
      if (a && await crm.transaction(q => applyAnswer(q, cur, def, s, a, now()))) answered += 1;
    }
  }
  return answered;
}

export async function runSend(writer: Writer | undefined, crm: MetaTransactional, published: SendPublished, switches: SendSwitches,
  settings: SendSettings, now: () => Date = () => new Date()): Promise<SendCount[]> {
  const cur = await sendModel(published);
  const plan = planSend(SEND_OBJECTS.map(d => ({ code: d.code, waiting: 1 })), switches);
  const companies = await crm.transaction(q => sendCompanies(q, cur.model));
  const out: SendCount[] = [];
  for (const def of SEND_OBJECTS) {
    if (!cur.shapes[def.object]) continue;
    const action = plan.items.find(i => i.code === def.code)!.action, send = action === 'SEND' && !!writer;
    for (const c of companies) {
      const count: SendCount = { object: def.object, code: def.code, action, companyId: c.companyId, ready: 0, refused: 0, written: 0, already: 0, failed: 0, answered: 0, failures: [] };
      if (!send) {
        // Rolled back: a preview writes nothing.
        const r = await crm.transaction(async q => { throw new Preview(await prepareSends(q, cur, def, c, settings, now()).then(p => ({ ready: p.prepared.length, refused: p.refused }))); })
          .catch(e => { if (e instanceof Preview) return e.value; throw e; });
        count.ready = r.ready; count.refused = r.refused;
      } else {
        const p = await crm.transaction(q => prepareSends(q, cur, def, c, settings, now()));
        count.ready = p.prepared.length; count.refused = p.refused;
        for (const req of p.prepared) {
          try {
            const result = await writer!.writeRequest(req.rows, NEXT_NUMBER);
            if (result === 'WRITTEN') count.written += 1; else count.already += 1;
            await crm.transaction(q => markSent(q, cur, def, c, req, now()));
          } catch (e) {
            const code = codeOf(e);
            count.failed += 1; if (!count.failures.includes(code)) count.failures.push(code);
            await crm.transaction(q => markWriteFailed(q, req.uKey, code));
          }
        }
      }
      out.push(count);
    }
    if (send) out.push({ object: def.object, code: def.code, action, companyId: null, ready: 0, refused: 0, written: 0, already: 0, failed: 0,
      answered: await readAnswers(writer!, crm, cur, def, now), failures: [] });
  }
  return out;
}
