// F4-4 over HTTP: the workflow editor's read and stage routes are admin work; publish and rollback of the staged map stay
// with config.publish.scope (a company admin gets 403). Memory version store, real AuthGuard. Synthetic.
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AdminVersions, MetadataVersions, WorkflowAdmin, memoryVersionStore } from '@dio-crm/engine';
import { env } from '../../config/env';
import { AuthGuard } from '../../security/security';
import { leadApprovalOff, readMetadata } from '../../../test/support/engine-fixture';
import { MetadataAdmin } from './metadata-admin';
import { MetadataAdminController, MetadataAdminService, MetadataWorkflowController } from './metadata-admin.controller';

let app: INestApplication;
let base = '';
let jwt: JwtService;
let versions: MetadataVersions;
const token = (publicId: string, permissions: string[] = []) =>
  jwt.sign({ sub: 1, publicId, loginId: publicId, name: publicId, companyId: -1, roles: [], permissions, scope: 'SELF' }, { secret: env.JWT_ACCESS_SECRET });
async function call(method: string, path: string, auth?: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const ADMIN = ['config.edit', 'config.publish.scope'];
const COMPANY_ADMIN = ['config.edit', 'config.publish'];
const V = '/api/engine/metadata/versions', W = '/api/engine/metadata/workflows';
const leadWorkflow = () => JSON.parse(readMetadata().find(f => f.path === 'metadata/objects/lead/workflow.json')!.content);

beforeAll(async () => {
  versions = new MetadataVersions(memoryVersionStore());
  const admin = new MetadataAdmin(new AdminVersions(versions), new WorkflowAdmin(versions));
  const moduleRef = await Test.createTestingModule({ imports: [JwtModule.register({})], controllers: [MetadataAdminController, MetadataWorkflowController], providers: [AuthGuard, MetadataAdminService] })
    .overrideProvider(MetadataAdminService).useValue({ admin }).compile();
  app = moduleRef.createNestApplication();
  await app.listen(0);
  base = await app.getUrl();
  jwt = moduleRef.get(JwtService);
  // F4 settings (no lead approval): this suite switches the lead workflow off, which an approval on it forbids (B01, below).
  await versions.publish(await versions.stage(leadApprovalOff(readMetadata()), 'seed'), 'seed');
});
afterAll(() => app.close());

describe('workflow editor routes (F4-4)', () => {
  it('needs a signed-in admin: 401 without a token, 403 for a non-admin on read and stage, even with a broken body', async () => {
    expect((await call('GET', `${W}/lead`)).status).toBe(401);
    const user = token('u1', ['config.read', 'account.read']);
    expect((await call('GET', `${W}/lead`, user)).status).toBe(403);
    expect((await call('POST', `${W}/lead`, user, { workflow: leadWorkflow() })).status).toBe(403);
    expect((await call('POST', `${W}/lead`, user, { nonsense: true })).status).toBe(403);
    expect((await call('POST', `${W}/lead`, token('p', ['config.publish.scope']), { workflow: leadWorkflow() })).status).toBe(403);
  });

  it('reads the map with the states of the code group, the actions with steps and the fields', async () => {
    const r = await call('GET', `${W}/lead`, token('ad', ADMIN));
    expect(r.status).toBe(200);
    expect(r.body.workflow).toEqual(leadWorkflow());
    expect(r.body.states.map((s: any) => s.code)).toEqual(['NEW', 'FIRST_VISIT', 'KEYMAN_MEETING', 'CONTACT_EXCLUDED', 'CONVERTED']);
    expect(r.body.actions.map((a: any) => a.key)).toEqual(expect.arrayContaining(['convert', 'to_first_visit', 'revert_to_new']));
    expect(r.body.fields.some((f: any) => f.key === 'status')).toBe(true);
    expect(r.body.canPublish).toBe(true);
    expect(r.body.states[0].label).toBe('신규등록');
    const en = await call('GET', `${W}/lead?locale=en-US`, token('ca', COMPANY_ADMIN));
    expect(en.body.canPublish).toBe(false);
    expect(en.body.actions.find((a: any) => a.key === 'convert').label).toBe('Convert');
    expect((await call('GET', `${W}/nope`, token('ad', ADMIN))).status).toBe(404);
  });

  it('refuses (422, with the issue codes) a map the load checks reject, and stages nothing', async () => {
    const ad = token('ad', ADMIN);
    const wrong = leadWorkflow();
    wrong.transitions[0].actionKey = 'to_keyman_meeting';
    const r = await call('POST', `${W}/lead`, ad, { workflow: wrong });
    expect(r.status).toBe(422);
    expect(r.body.issues.map((i: any) => i.code)).toContain('W01_WORKFLOW_ACTION_STATE');
    expect((await call('POST', `${W}/lead`, ad, { workflow: 'x' })).status).toBe(422);
    expect((await call('POST', `${W}/lead`, ad, { workflow: leadWorkflow(), extra: 1 })).status).toBe(400);
  });

  it('stages only workflow.json; a company admin cannot publish or roll it back; the platform admin can', async () => {
    const ad = token('ad', ADMIN), ca = token('ca', COMPANY_ADMIN);
    const off = { ...leadWorkflow(), enabled: false };
    const staged = await call('POST', `${W}/lead`, ca, { workflow: off, note: 'off' });
    expect(staged.status).toBe(201);
    const before = (await versions.published())!.files;
    const id = staged.body.id;
    expect((await call('POST', `${V}/${id}/publish`, ca)).status).toBe(403);
    expect((await call('POST', `${V}/${id}/publish`, ad))).toMatchObject({ status: 200, body: { id, status: 'published' } });
    const after = (await versions.published())!.files;
    const changed = after.filter(f => before.find(b => b.path === f.path)?.content !== f.content).map(f => f.path);
    expect(changed).toEqual(['metadata/objects/lead/workflow.json']);
    expect(JSON.parse(after.find(f => f.path === 'metadata/objects/lead/workflow.json')!.content).enabled).toBe(false);
    expect((await call('POST', `${V}/rollback`, ca)).status).toBe(403);
    expect((await call('POST', `${V}/rollback`, ad)).status).toBe(200);
    expect(JSON.parse((await versions.published())!.files.find(f => f.path === 'metadata/objects/lead/workflow.json')!.content).enabled).toBe(true);
  });
});
