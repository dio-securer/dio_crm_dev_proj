// F13b-5: the send plan (CRM -> ERP). Requests wait in crm_interface_log; the worker would write them to the relay request
// tables. Three switches guard it: the worker setting (enabled), the list of interfaces allowed, and the command's own
// "for real" flag. Until all three are on the plan is a preview. Even then an interface needs its column map (CRM field ->
// relay column): account, contract (with its payment plan) and order have one (relay-send-map.ts); direct work has none yet.

/** table: the relay request table on 158 (SDC710_CRM: the task list name; the documents said SDC710_IF). */
export interface SendInterface { code: string; table: string | null; columnMap: boolean }
export const SEND_INTERFACES: readonly SendInterface[] = [
  { code: 'IF-ERP-002', table: 'BCV100_CRM', columnMap: true },
  { code: 'IF-ERP-004', table: 'SSF100_CRM', columnMap: true },
  { code: 'IF-ERP-007', table: 'SDB100_CRM', columnMap: true },
  { code: 'IF-ERP-011', table: 'SDC130_CRM', columnMap: true },
  { code: 'IF-ERP-012', table: 'SDC710_CRM', columnMap: false },
];

export interface SendSwitches { enabled: boolean; interfaces: string[]; forReal: boolean }
export type SendAction = 'SEND' | 'WOULD_SEND' | 'NO_RELAY_TABLE' | 'NOT_A_SEND_INTERFACE' | 'NOT_SWITCHED_ON' | 'NO_COLUMN_MAP';
export interface SendItem { code: string; table: string | null; waiting: number; action: SendAction }
export interface SendPlan { mode: 'PREVIEW' | 'SEND'; items: SendItem[] }

export function planSend(waiting: { code: string; waiting: number }[], s: SendSwitches): SendPlan {
  const armed = s.enabled && s.forReal && s.interfaces.length > 0;
  const items = waiting.map(w => {
    const i = SEND_INTERFACES.find(x => x.code === w.code);
    const table = i?.table ?? null;
    const action: SendAction = !i ? 'NOT_A_SEND_INTERFACE' : !table ? 'NO_RELAY_TABLE' : !armed ? 'WOULD_SEND'
      : !s.interfaces.includes(i.code) ? 'NOT_SWITCHED_ON' : !i.columnMap ? 'NO_COLUMN_MAP' : 'SEND';
    return { code: w.code, table, waiting: w.waiting, action };
  });
  return { mode: items.some(i => i.action === 'SEND') ? 'SEND' : 'PREVIEW', items };
}
