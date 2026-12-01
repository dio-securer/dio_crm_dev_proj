// Approval requests and their steps (F5-2, docs/framework/design/F5-approval.md). The tables are made on first use, in the
// same transaction as the write (as crm_record_change). Every statement is inside one company. A record is named by its
// physical table and id, like the change log. That a record has at most one PENDING request is kept by the record's row
// lock: every write path locks the record row first (engine-actions, engine-writes), then reads or writes the request.
import type { ApprovalState, ApprovalStep, RecordValue, RequestStatus, StepStatus } from '@dio-crm/engine';
import { userKey } from '@dio-crm/engine';
import type { MetaQuery } from './crm-meta-version-store';
import type { RecordScope } from './crm-obj-sql';
import { dateTimeParam } from './sql-params';

const REQUEST = 'crm_approval_request', STEP = 'crm_approval_step';
export const CRM_APPROVAL_SCHEMA = [
  `IF OBJECT_ID(N'dbo.${REQUEST}', N'U') IS NULL
CREATE TABLE dbo.[${REQUEST}] ([id] BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT [pk_${REQUEST}] PRIMARY KEY, [company_id] BIGINT NOT NULL, [object_key] NVARCHAR(100) NOT NULL, [record_table] NVARCHAR(128) NOT NULL, [record_id] BIGINT NOT NULL, [action_key] NVARCHAR(100) NOT NULL, [from_state] NVARCHAR(100) NULL, [to_state] NVARCHAR(100) NULL, [inputs_json] NVARCHAR(MAX) NOT NULL, [policy_id] NVARCHAR(100) NOT NULL, [route_json] NVARCHAR(MAX) NOT NULL, [requester] NVARCHAR(100) NOT NULL, [requester_roles_json] NVARCHAR(MAX) NOT NULL, [requester_token_json] NVARCHAR(MAX) NULL, [version_id] BIGINT NOT NULL, [status] NVARCHAR(20) NOT NULL, [current_step] INT NOT NULL, [requested_at] DATETIME2(3) NOT NULL, [closed_at] DATETIME2(3) NULL, [closed_by] NVARCHAR(100) NULL)`,
  `IF OBJECT_ID(N'dbo.${STEP}', N'U') IS NULL
CREATE TABLE dbo.[${STEP}] ([id] BIGINT IDENTITY(1,1) NOT NULL CONSTRAINT [pk_${STEP}] PRIMARY KEY, [company_id] BIGINT NOT NULL, [request_id] BIGINT NOT NULL, [step_no] INT NOT NULL, [step_key] NVARCHAR(100) NOT NULL, [approver] NVARCHAR(100) NOT NULL, [status] NVARCHAR(20) NOT NULL, [decided_at] DATETIME2(3) NULL, [comment] NVARCHAR(500) NULL)`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_${REQUEST}_record' AND object_id = OBJECT_ID(N'dbo.${REQUEST}'))
CREATE INDEX [ix_${REQUEST}_record] ON dbo.[${REQUEST}] ([company_id], [record_table], [record_id], [status])`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_${REQUEST}_requester' AND object_id = OBJECT_ID(N'dbo.${REQUEST}'))
CREATE INDEX [ix_${REQUEST}_requester] ON dbo.[${REQUEST}] ([company_id], [requester], [status])`,
  `IF NOT EXISTS (SELECT 1 FROM sys.indexes WHERE name = N'ix_${STEP}_approver' AND object_id = OBJECT_ID(N'dbo.${STEP}'))
CREATE INDEX [ix_${STEP}_approver] ON dbo.[${STEP}] ([company_id], [approver], [status])`,
];

/**
 * Columns added after F5-2 made the table (it may already exist in a database): each is added once, NULL for the old rows.
 * An old row without a token is read as an empty token (no permissions, no units), so its last approval fails closed.
 */
export const CRM_APPROVAL_MIGRATIONS = [
  `IF COL_LENGTH(N'dbo.${REQUEST}', N'requester_token_json') IS NULL
ALTER TABLE dbo.[${REQUEST}] ADD [requester_token_json] NVARCHAR(MAX) NULL`,
];

/**
 * What a new request stores: the action as asked, the route with its approvers fixed now, and who asked with which roles.
 * `requesterToken` keeps the rest of the requester's token the engine reads (id as spelled, permissions, units), so the last approval
 * runs the transition as the requester was then; grants and the org chart are taken from the settings published then.
 */
export interface NewApprovalRequest {
  objectKey: string; recordTable: string; recordId: number; actionKey: string; fromState: string | null; toState: string | null;
  inputs: Record<string, RecordValue>; policyId: string; route: unknown; requesterRoles: readonly string[];
  requesterToken: { userId: string; permissions: string[]; unitIds: string[] }; versionId: number;
  state: ApprovalState;
}
export interface StoredApproval extends Omit<NewApprovalRequest, 'state' | 'requesterRoles'> {
  id: string; requester: string; requesterRoles: string[]; status: RequestStatus; currentStep: number; requestedAt: string;
  closedAt?: string; closedBy?: string; steps: ApprovalStep[];
}
export type ApprovalBox = 'todo' | 'mine';
export interface ApprovalListQuery { box: ApprovalBox; user: string; status?: RequestStatus; limit: number; offset: number }

/** Approval work inside a record transaction (RecordTx.approvals). */
export interface ApprovalTx {
  create(scope: RecordScope, request: NewApprovalRequest): Promise<StoredApproval>;
  /** The PENDING request of one record, if any. Call it after the record row is locked. */
  pendingFor(scope: RecordScope, recordTable: string, recordId: number): Promise<StoredApproval | undefined>;
  /** One request with an update lock; lock the record first, then the request (the one order every approval path takes). */
  getForUpdate(scope: RecordScope, id: number): Promise<StoredApproval | undefined>;
  get(scope: RecordScope, id: number): Promise<StoredApproval | undefined>;
  /** Writes the state that applyDecision returned: the request's status and step, and every step that changed. */
  save(scope: RecordScope, before: StoredApproval, after: ApprovalState): Promise<StoredApproval>;
  /** The requests of one record, newest first. */
  listForRecord(scope: RecordScope, recordTable: string, recordId: number): Promise<StoredApproval[]>;
  /** My approval box: `todo` the requests whose pending step is mine, `mine` the requests I made. Newest first. */
  list(scope: RecordScope, q: ApprovalListQuery): Promise<StoredApproval[]>;
}

type Row = Record<string, unknown>;
const at = (v: unknown) => (v === null || v === undefined ? undefined : (v instanceof Date ? v : new Date(String(v))).toISOString());
const json = (v: unknown) => JSON.stringify(v ?? null);
const COLUMNS = '[id], [object_key], [record_table], [record_id], [action_key], [from_state], [to_state], [inputs_json], [policy_id], [route_json], [requester], [requester_roles_json], [requester_token_json], [version_id], [status], [current_step], [requested_at], [closed_at], [closed_by]';

function requestOf(r: Row, steps: ApprovalStep[]): StoredApproval {
  return {
    id: String(r.id), objectKey: String(r.object_key), recordTable: String(r.record_table), recordId: Number(r.record_id), actionKey: String(r.action_key),
    fromState: r.from_state === null ? null : String(r.from_state), toState: r.to_state === null ? null : String(r.to_state),
    inputs: JSON.parse(String(r.inputs_json)), policyId: String(r.policy_id), route: JSON.parse(String(r.route_json)), requester: String(r.requester),
    requesterRoles: JSON.parse(String(r.requester_roles_json)), requesterToken: r.requester_token_json === null || r.requester_token_json === undefined ? { userId: String(r.requester), permissions: [], unitIds: [] } : JSON.parse(String(r.requester_token_json)), versionId: Number(r.version_id), status: String(r.status) as RequestStatus,
    currentStep: Number(r.current_step), requestedAt: at(r.requested_at)!,
    ...(r.closed_at !== null && r.closed_at !== undefined ? { closedAt: at(r.closed_at) } : {}),
    ...(r.closed_by !== null && r.closed_by !== undefined ? { closedBy: String(r.closed_by) } : {}), steps,
  };
}
const stepOf = (r: Row): ApprovalStep => ({
  stepNo: Number(r.step_no), stepKey: String(r.step_key), approver: String(r.approver), status: String(r.status) as StepStatus,
  ...(r.decided_at !== null && r.decided_at !== undefined ? { decidedAt: at(r.decided_at) } : {}),
  ...(r.comment !== null && r.comment !== undefined ? { comment: String(r.comment) } : {}),
});

export function approvalTx(query: MetaQuery, now: Date): ApprovalTx {
  let ready = false;
  const ensure = async () => { if (ready) return; for (const s of [...CRM_APPROVAL_SCHEMA, ...CRM_APPROVAL_MIGRATIONS]) await query(s); ready = true; };
  const withSteps = async (scope: RecordScope, rows: Row[]): Promise<StoredApproval[]> => {
    const out: StoredApproval[] = [];
    for (const r of rows) {
      const steps = (await query(`SELECT [step_no], [step_key], [approver], [status], [decided_at], [comment] FROM dbo.[${STEP}] WHERE [company_id] = @company AND [request_id] = @request ORDER BY [step_no]`,
        { company: scope.companyId, request: Number(r.id) })).recordset.map(stepOf);
      out.push(requestOf(r, steps));
    }
    return out;
  };
  const one = async (scope: RecordScope, id: number, lock: boolean) => {
    await ensure();
    const rows = (await query(`SELECT ${COLUMNS} FROM dbo.[${REQUEST}]${lock ? ' WITH (UPDLOCK, ROWLOCK)' : ''} WHERE [company_id] = @company AND [id] = @id`, { company: scope.companyId, id })).recordset;
    return (await withSteps(scope, rows))[0];
  };
  const insertStep = (scope: RecordScope, request: number, s: ApprovalStep) => query(
    `INSERT INTO dbo.[${STEP}] ([company_id], [request_id], [step_no], [step_key], [approver], [status], [decided_at], [comment]) VALUES (@company, @request, @no, @key, @approver, @status, @decided, @comment)`,
    { company: scope.companyId, request, no: s.stepNo, key: s.stepKey, approver: userKey(s.approver), status: s.status, decided: dateTimeParam(s.decidedAt ?? null), comment: s.comment ?? null });
  return {
    async create(scope, r) {
      await ensure();
      const id = Number((await query(`INSERT INTO dbo.[${REQUEST}] ([company_id], [object_key], [record_table], [record_id], [action_key], [from_state], [to_state], [inputs_json], [policy_id], [route_json], [requester], [requester_roles_json], [requester_token_json], [version_id], [status], [current_step], [requested_at]) OUTPUT INSERTED.[id] VALUES (@company, @object, @table, @record, @action, @from, @to, @inputs, @policy, @route, @requester, @roles, @token, @version, @status, @step, @at)`,
        { company: scope.companyId, object: r.objectKey, table: r.recordTable, record: r.recordId, action: r.actionKey, from: r.fromState, to: r.toState, inputs: json(r.inputs), policy: r.policyId,
          route: json(r.route), requester: userKey(r.state.requester), roles: json([...r.requesterRoles]), token: json(r.requesterToken), version: r.versionId, status: r.state.status, step: r.state.currentStep, at: dateTimeParam(now) })).recordset[0].id);
      for (const s of r.state.steps) await insertStep(scope, id, s);
      return (await one(scope, id, false))!;
    },
    async pendingFor(scope, recordTable, recordId) {
      await ensure();
      const rows = (await query(`SELECT ${COLUMNS} FROM dbo.[${REQUEST}] WHERE [company_id] = @company AND [record_table] = @table AND [record_id] = @record AND [status] = @status ORDER BY [id] DESC`,
        { company: scope.companyId, table: recordTable, record: recordId, status: 'PENDING' })).recordset;
      return (await withSteps(scope, rows.slice(0, 1)))[0];
    },
    getForUpdate: (scope, id) => one(scope, id, true),
    get: (scope, id) => one(scope, id, false),
    async save(scope, before, after) {
      const id = Number(before.id);
      await query(`UPDATE dbo.[${REQUEST}] SET [status] = @status, [current_step] = @step, [closed_at] = @closedAt, [closed_by] = @closedBy WHERE [company_id] = @company AND [id] = @id`,
        { company: scope.companyId, id, status: after.status, step: after.currentStep, closedAt: dateTimeParam(after.closedAt ?? null), closedBy: after.closedBy ? userKey(after.closedBy) : null });
      for (const s of after.steps) {
        const was = before.steps.find(x => x.stepNo === s.stepNo);
        if (!was) { await insertStep(scope, id, s); continue; }
        if (was.status === s.status && was.decidedAt === s.decidedAt && was.comment === s.comment) continue;
        await query(`UPDATE dbo.[${STEP}] SET [status] = @status, [decided_at] = @decided, [comment] = @comment WHERE [company_id] = @company AND [request_id] = @request AND [step_no] = @no`,
          { company: scope.companyId, request: id, no: s.stepNo, status: s.status, decided: dateTimeParam(s.decidedAt ?? null), comment: s.comment ?? null });
      }
      return (await one(scope, id, false))!;
    },
    async listForRecord(scope, recordTable, recordId) {
      await ensure();
      const rows = (await query(`SELECT ${COLUMNS} FROM dbo.[${REQUEST}] WHERE [company_id] = @company AND [record_table] = @table AND [record_id] = @record ORDER BY [id] DESC`,
        { company: scope.companyId, table: recordTable, record: recordId })).recordset;
      return withSteps(scope, rows);
    },
    async list(scope, q) {
      await ensure();
      const params: Record<string, unknown> = { company: scope.companyId, user: userKey(q.user), limit: q.limit, offset: q.offset };
      const where = ['[company_id] = @company'];
      if (q.box === 'mine') where.push('[requester] = @user');
      else {
        where.push(`[status] = @pending AND EXISTS (SELECT 1 FROM dbo.[${STEP}] s WHERE s.[company_id] = @company AND s.[request_id] = r.[id] AND s.[step_no] = r.[current_step] AND s.[status] = @pending AND s.[approver] = @user)`);
        params.pending = 'PENDING';
      }
      if (q.status) { where.push('[status] = @status'); params.status = q.status; }
      const rows = (await query(`SELECT ${COLUMNS} FROM dbo.[${REQUEST}] r WHERE ${where.join(' AND ')} ORDER BY [id] DESC OFFSET @offset ROWS FETCH NEXT @limit ROWS ONLY`, params)).recordset;
      return withSteps(scope, rows);
    },
  };
}
