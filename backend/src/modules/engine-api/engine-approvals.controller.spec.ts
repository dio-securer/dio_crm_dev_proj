// HTTP layer of approval (F5-3): the real AuthGuard and both controllers over the engine records on the SQLite fake, with the
// virtual org chart of company -1 as the approved chart. Status codes and error codes as the screens will see them.
import * as fs from 'node:fs';
import * as path from 'node:path';
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { env } from '../../config/env';
import { AuthGuard } from '../../security/security';
import { engineFixture, readMetadata } from '../../../test/support/engine-fixture';
import { EngineApiController } from './engine-api.controller';
import { EngineApiService } from './engine-api.service';
import { EngineApprovalsController } from './engine-approvals.controller';

const chart = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../../../metadata/security/org/virtual_domestic_sales.json'), 'utf8'));
let app: INestApplication;
let base = '';
let jwt: JwtService;
const token = (publicId: string, role: string) =>
  jwt.sign({ sub: 1, publicId, loginId: publicId, name: publicId, companyId: -1, roles: [role], permissions: [], scope: 'SELF' }, { secret: env.JWT_ACCESS_SECRET });
async function call(method: string, url: string, auth?: string, body?: unknown) {
  const res = await fetch(`${base}${url}`, { method, headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}

beforeAll(async () => {
  const { api } = await engineFixture(readMetadata({ security: true }), { approved: async () => chart });
  const moduleRef = await Test.createTestingModule({ imports: [JwtModule.register({})], controllers: [EngineApiController, EngineApprovalsController], providers: [AuthGuard, EngineApiService] })
    .overrideProvider(EngineApiService).useValue({ records: api }).compile();
  app = moduleRef.createNestApplication();
  await app.listen(0);
  base = await app.getUrl();
  jwt = moduleRef.get(JwtService);
});
afterAll(() => app.close());

describe('approval over HTTP (F5-3)', () => {
  it('asks, locks, lists, refuses the wrong people with their codes, and approves', async () => {
    const rep = token('v-sales-gangnam-1', 'SALES_REP'), head = token('v-br-gangnam-head', 'BRANCH_MANAGER');
    expect((await call('GET', '/api/engine/approvals')).status).toBe(401);
    const lead = (await call('POST', '/api/engine/objects/lead/records', rep, { hospital_name: 'HTTP' })).body;
    const rec = `/api/engine/objects/lead/records/${lead.id}`;
    const asked = await call('POST', `${rec}/actions/exclude`, rep, { reason: 'dup' });
    expect(asked).toMatchObject({ status: 201, body: { approval: { status: 'PENDING', approver: 'V-BR-GANGNAM-HEAD' }, values: { status: 'NEW' } } });
    const id = asked.body.approval.requestId, A = `/api/engine/approvals/${id}`;
    expect(await call('PATCH', rec, rep, { phone: '1' })).toMatchObject({ status: 409, body: { error: 'APPROVAL_PENDING' } });
    expect((await call('GET', `${rec}/actions`, head)).body.pending).toMatchObject({ requestId: id, isApprover: true });
    expect((await call('GET', '/api/engine/approvals?box=todo', head)).body.items.map((i: any) => i.id)).toEqual([id]);
    expect((await call('GET', `${rec}/approvals`, rep)).body.items.map((i: any) => i.status)).toEqual(['PENDING']);
    expect(await call('POST', `${A}/approve`, rep, {})).toMatchObject({ status: 403, body: { error: 'SELF_APPROVAL' } });
    expect(await call('POST', `${A}/cancel`, head, {})).toMatchObject({ status: 403, body: { error: 'NOT_REQUESTER' } });
    expect(await call('POST', `${A}/reject`, head, {})).toMatchObject({ status: 400, body: { error: 'INVALID_DECISION_INPUT' } });
    expect(await call('GET', A, token('v-sales-jongno-1', 'SALES_REP'))).toMatchObject({ status: 404, body: { error: 'APPROVAL_NOT_FOUND' } });
    expect(await call('GET', '/api/engine/approvals/abc', head)).toMatchObject({ status: 404 });
    const done = await call('POST', `${A}/approve`, head, { comment: 'ok' });
    expect(done).toMatchObject({ status: 201, body: { request: { status: 'APPROVED' }, record: { values: { status: 'CONTACT_EXCLUDED' } } } });
    expect(await call('POST', `${A}/approve`, head, {})).toMatchObject({ status: 409, body: { error: 'APPROVAL_NOT_PENDING' } });
  });
});
