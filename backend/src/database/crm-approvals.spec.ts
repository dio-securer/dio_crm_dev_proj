// Approval and engine notification tables on the SQLite fake (F5-2): made on first use, write and read back, one company
// only, the approval boxes, rollback with the record transaction.
import { applyDecision, newRequestState } from '@dio-crm/engine';
import { testDb } from '../../test/support/pglite-db';
import type { NewApprovalRequest } from './crm-approvals';
import { SqlObjectRecords } from './crm-obj-store';

const at = new Date('2026-12-01T03:00:00.000Z');
const s1 = { companyId: 1, actor: 's-1a-1' }, other = { companyId: 2, actor: 's-1a-1' };
const steps = [{ stepNo: 1, stepKey: 'first', approver: 'h-br', unitId: 'br' }, { stepNo: 2, stepKey: 'second', approver: 'h-div', unitId: 'div' }];
const request = (recordId = 7): NewApprovalRequest => ({
  objectKey: 'lead', recordTable: 'crm_obj_lead', recordId, actionKey: 'exclude', fromState: 'NEW', toState: 'CONTACT_EXCLUDED',
  inputs: { reason: 'dup' }, policyId: 'gate', route: { key: 'two', approvers: ['H-BR', 'H-DIV'] }, requesterRoles: ['SALES'], requesterToken: { userId: 's-1a-1', permissions: ['p'], unitIds: ['9'] }, versionId: 3,
  state: newRequestState('s-1a-1', steps),
});
const setup = () => { const db = testDb(); return { db, store: new SqlObjectRecords(db) }; };

describe('approval tables', () => {
  it('are made on first use and give back what was written, ids in upper case', async () => {
    const { db, store } = setup();
    expect((await db.tables())).toEqual([]);
    const made = await store.transact(at, tx => tx.approvals.create(s1, request()));
    expect((await db.tables())).toEqual(['crm_approval_request', 'crm_approval_step']);
    expect(made).toEqual({
      id: '1', objectKey: 'lead', recordTable: 'crm_obj_lead', recordId: 7, actionKey: 'exclude', fromState: 'NEW', toState: 'CONTACT_EXCLUDED',
      inputs: { reason: 'dup' }, policyId: 'gate', route: { key: 'two', approvers: ['H-BR', 'H-DIV'] }, requester: 'S-1A-1', requesterRoles: ['SALES'], requesterToken: { userId: 's-1a-1', permissions: ['p'], unitIds: ['9'] },
      versionId: 3, status: 'PENDING', currentStep: 1, requestedAt: at.toISOString(),
      steps: [{ stepNo: 1, stepKey: 'first', approver: 'H-BR', status: 'PENDING' }, { stepNo: 2, stepKey: 'second', approver: 'H-DIV', status: 'WAITING' }],
    });
    expect(await store.transact(at, tx => tx.approvals.get(s1, 1))).toEqual(made);
    expect(await store.transact(at, tx => tx.approvals.pendingFor(s1, 'crm_obj_lead', 7))).toEqual(made);
    expect(await store.transact(at, tx => tx.approvals.pendingFor(s1, 'crm_obj_lead', 8))).toBeUndefined();
    expect(await store.transact(at, tx => tx.approvals.pendingFor(s1, 'crm_obj_account', 7))).toBeUndefined();
  });

  it('locks the request when asked, and saves each decision with the steps that changed', async () => {
    const { db, store } = setup();
    await store.transact(at, tx => tx.approvals.create(s1, request()));
    const later = new Date('2026-12-01T04:00:00.000Z');
    const advanced = await store.transact(later, async tx => {
      const before = (await tx.approvals.getForUpdate(s1, 1))!;
      const r = applyDecision(before, { kind: 'approve', by: 'h-br', at: later.toISOString(), text: 'ok' });
      if (!r.ok) throw new Error(r.error);
      return tx.approvals.save(s1, before, r.state);
    });
    expect(db.log.some(l => /FROM "crm_approval_request" WHERE .* FOR UPDATE$/.test(l.text))).toBe(true);
    expect(advanced.currentStep).toBe(2);
    expect(advanced.steps).toEqual([{ stepNo: 1, stepKey: 'first', approver: 'H-BR', status: 'APPROVED', decidedAt: later.toISOString(), comment: 'ok' },
      { stepNo: 2, stepKey: 'second', approver: 'H-DIV', status: 'PENDING' }]);
    const closed = await store.transact(later, async tx => {
      const before = (await tx.approvals.getForUpdate(s1, 1))!;
      const r = applyDecision(before, { kind: 'reject', by: 'H-DIV', at: later.toISOString(), text: 'no' });
      if (!r.ok) throw new Error(r.error);
      return tx.approvals.save(s1, before, r.state);
    });
    expect(closed).toMatchObject({ status: 'REJECTED', closedAt: later.toISOString(), closedBy: 'H-DIV' });
    expect(closed.steps.map(s => s.status)).toEqual(['APPROVED', 'REJECTED']);
    expect(await store.transact(at, tx => tx.approvals.pendingFor(s1, 'crm_obj_lead', 7))).toBeUndefined();
  });

  it('lists a record newest first, and the boxes: todo is the pending step of mine, mine is what I asked', async () => {
    const { store } = setup();
    await store.transact(at, async tx => { await tx.approvals.create(s1, request(7)); await tx.approvals.create(s1, request(7)); await tx.approvals.create(s1, request(9)); });
    const ids = (list: { id: string }[]) => list.map(r => r.id);
    expect(ids(await store.transact(at, tx => tx.approvals.listForRecord(s1, 'crm_obj_lead', 7)))).toEqual(['2', '1']);
    const page = { limit: 50, offset: 0 };
    expect(ids(await store.transact(at, tx => tx.approvals.list(s1, { box: 'todo', user: 'h-br', ...page })))).toEqual(['3', '2', '1']);
    expect(ids(await store.transact(at, tx => tx.approvals.list(s1, { box: 'todo', user: 'h-div', ...page })))).toEqual([]);
    expect(ids(await store.transact(at, tx => tx.approvals.list(s1, { box: 'mine', user: 's-1a-1', ...page })))).toEqual(['3', '2', '1']);
    expect(ids(await store.transact(at, tx => tx.approvals.list(s1, { box: 'mine', user: 's-1a-1', limit: 1, offset: 1 })))).toEqual(['2']);
    await store.transact(at, async tx => {
      const before = (await tx.approvals.getForUpdate(s1, 1))!;
      const r = applyDecision(before, { kind: 'approve', by: 'H-BR', at: at.toISOString() });
      if (r.ok) await tx.approvals.save(s1, before, r.state);
    });
    expect(ids(await store.transact(at, tx => tx.approvals.list(s1, { box: 'todo', user: 'h-br', ...page })))).toEqual(['3', '2']);
    expect(ids(await store.transact(at, tx => tx.approvals.list(s1, { box: 'todo', user: 'H-DIV', ...page })))).toEqual(['1']);
    expect(ids(await store.transact(at, tx => tx.approvals.list(s1, { box: 'mine', user: 's-1a-1', status: 'PENDING', ...page })))).toEqual(['3', '2', '1']);
    expect(ids(await store.transact(at, tx => tx.approvals.list(s1, { box: 'mine', user: 's-1a-1', status: 'APPROVED', ...page })))).toEqual([]);
  });

  it('never shows or changes another company', async () => {
    const { store } = setup();
    await store.transact(at, tx => tx.approvals.create(s1, request()));
    const page = { limit: 50, offset: 0 };
    expect(await store.transact(at, tx => tx.approvals.get(other, 1))).toBeUndefined();
    expect(await store.transact(at, tx => tx.approvals.getForUpdate(other, 1))).toBeUndefined();
    expect(await store.transact(at, tx => tx.approvals.pendingFor(other, 'crm_obj_lead', 7))).toBeUndefined();
    expect(await store.transact(at, tx => tx.approvals.listForRecord(other, 'crm_obj_lead', 7))).toEqual([]);
    expect(await store.transact(at, tx => tx.approvals.list(other, { box: 'mine', user: 's-1a-1', ...page }))).toEqual([]);
    expect(await store.transact(at, tx => tx.approvals.list(other, { box: 'todo', user: 'h-br', ...page }))).toEqual([]);
  });

  it('adds a column a table made before it lacks, and reads its old rows with an empty token', async () => {
    const { db, store } = setup();
    await db.exec(`CREATE TABLE "crm_approval_request" ("id" BIGINT GENERATED BY DEFAULT AS IDENTITY PRIMARY KEY, "company_id" BIGINT NOT NULL, "object_key" VARCHAR(100) NOT NULL, "record_table" VARCHAR(128) NOT NULL, "record_id" BIGINT NOT NULL, "action_key" VARCHAR(100) NOT NULL, "from_state" VARCHAR(100) NULL, "to_state" VARCHAR(100) NULL, "inputs_json" TEXT NOT NULL, "policy_id" VARCHAR(100) NOT NULL, "route_json" TEXT NOT NULL, "requester" VARCHAR(100) NOT NULL, "requester_roles_json" TEXT NOT NULL, "version_id" BIGINT NOT NULL, "status" VARCHAR(20) NOT NULL, "current_step" INT NOT NULL, "requested_at" TIMESTAMPTZ NOT NULL, "closed_at" TIMESTAMPTZ NULL, "closed_by" VARCHAR(100) NULL)`);
    await db.exec(`INSERT INTO "crm_approval_request" ("company_id", "object_key", "record_table", "record_id", "action_key", "inputs_json", "policy_id", "route_json", "requester", "requester_roles_json", "version_id", "status", "current_step", "requested_at") VALUES (1, 'lead', 'crm_obj_lead', 5, 'exclude', '{}', 'gate', '{}', 'S-OLD', '[]', 1, 'PENDING', 1, '2026-12-01T00:00:00.000Z')`);
    const old = await store.transact(at, tx => tx.approvals.get(s1, 1));
    expect(old?.requesterToken).toEqual({ userId: 'S-OLD', permissions: [], unitIds: [] });
    const cols = ((await db.columns('crm_approval_request')) as any[]).map(c => c.name);
    expect(cols).toContain('requester_token_json');
    const made = await store.transact(at, tx => tx.approvals.create(s1, request(9)));
    expect(made.requesterToken).toEqual({ userId: 's-1a-1', permissions: ['p'], unitIds: ['9'] });
  });

  it('roll back with the record transaction', async () => {
    const { store } = setup();
    await expect(store.transact(at, async tx => { await tx.approvals.create(s1, request()); throw new Error('later step failed'); })).rejects.toThrow('later step failed');
    expect(await store.transact(at, tx => tx.approvals.pendingFor(s1, 'crm_obj_lead', 7))).toBeUndefined();
  });
});

describe('engine notification table', () => {
  const note = (recipient: string, recordId = 7) => ({ recipient, eventKey: 'APPROVAL_REQUESTED', objectKey: 'lead', recordTable: 'crm_obj_lead', recordId, requestId: 1, params: { action: 'exclude' } });
  const page = { limit: 50, offset: 0 };

  it('is made on first write; nothing to write makes nothing', async () => {
    const { db, store } = setup();
    await store.transact(at, tx => tx.notifications.write(s1, []));
    expect((await db.tables())).toEqual([]);
    await store.transact(at, tx => tx.notifications.write(s1, [note('h-br')]));
    expect((await db.tables())).toEqual(['crm_engine_notification']);
  });

  it('gives the recipient their notifications newest first, unread only when asked, and marks them read', async () => {
    const { store } = setup();
    await store.transact(at, tx => tx.notifications.write(s1, [note('h-br', 7), note('h-div', 7), note('H-BR', 8)]));
    const list = await store.transact(at, tx => tx.notifications.list(s1, { recipient: 'h-br', ...page }));
    expect(list.map(n => [n.id, n.recordId])).toEqual([['3', 8], ['1', 7]]);
    expect(list[1]).toEqual({ id: '1', recipient: 'H-BR', eventKey: 'APPROVAL_REQUESTED', objectKey: 'lead', recordTable: 'crm_obj_lead', recordId: 7, requestId: 1,
      actor: 'S-1A-1', params: { action: 'exclude' }, createdAt: at.toISOString(), readAt: null });
    expect(await store.transact(at, tx => tx.notifications.markRead(s1, 'h-br', 1))).toBe(true);
    expect(await store.transact(at, tx => tx.notifications.markRead(s1, 'h-br', 1))).toBe(true);
    // Somebody else's notification is not found.
    expect(await store.transact(at, tx => tx.notifications.markRead(s1, 'h-br', 2))).toBe(false);
    expect((await store.transact(at, tx => tx.notifications.list(s1, { recipient: 'h-br', unread: true, ...page }))).map(n => n.id)).toEqual(['3']);
    await store.transact(at, tx => tx.notifications.markAllRead(s1, 'H-BR'));
    expect(await store.transact(at, tx => tx.notifications.list(s1, { recipient: 'h-br', unread: true, ...page }))).toEqual([]);
    expect((await store.transact(at, tx => tx.notifications.list(s1, { recipient: 'h-div', unread: true, ...page }))).map(n => n.id)).toEqual(['2']);
  });

  it('never shows or changes another company', async () => {
    const { store } = setup();
    await store.transact(at, tx => tx.notifications.write(s1, [note('h-br')]));
    expect(await store.transact(at, tx => tx.notifications.list(other, { recipient: 'h-br', ...page }))).toEqual([]);
    expect(await store.transact(at, tx => tx.notifications.markRead(other, 'h-br', 1))).toBe(false);
    await store.transact(at, tx => tx.notifications.markAllRead(other, 'h-br'));
    expect((await store.transact(at, tx => tx.notifications.list(s1, { recipient: 'h-br', unread: true, ...page }))).length).toBe(1);
  });
});
