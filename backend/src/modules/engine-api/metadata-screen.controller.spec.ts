// F6-1 over HTTP: the screen editor's read, stage and changed-files routes are admin work (config.edit); publish and rollback
// stay with config.publish.scope; a refused edit is 422 with its refusals; a stale base is 409. Memory version store, real
// AuthGuard. Synthetic.
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AdminVersions, MetadataVersions, ScreenAdmin, WorkflowAdmin, memoryVersionStore } from '@dio-crm/engine';
import { env } from '../../config/env';
import { AuthGuard } from '../../security/security';
import { readJson, readMetadata } from '../../../test/support/engine-fixture';
import { MetadataAdmin } from './metadata-admin';
import { MetadataAdminController, MetadataAdminService, MetadataScreenController, MetadataWorkflowController } from './metadata-admin.controller';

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
const V = '/api/engine/metadata/versions', S = '/api/engine/metadata/screens', W = '/api/engine/metadata/workflows';
const DETAIL = 'metadata/objects/lead/screens/detail.json';
// F10-6: the lead detail screen is kept in chunks (screens/detail/NN.json).
const isDetail = (p: string) => p.startsWith('metadata/objects/lead/screens/detail/');
const published = async () => (await versions.published())!;

beforeAll(async () => {
  versions = new MetadataVersions(memoryVersionStore());
  const admin = new MetadataAdmin(new AdminVersions(versions), new WorkflowAdmin(versions), new ScreenAdmin(versions));
  const moduleRef = await Test.createTestingModule({ imports: [JwtModule.register({})], controllers: [MetadataAdminController, MetadataWorkflowController, MetadataScreenController], providers: [AuthGuard, MetadataAdminService] })
    .overrideProvider(MetadataAdminService).useValue({ admin }).compile();
  app = moduleRef.createNestApplication();
  await app.listen(0);
  base = await app.getUrl();
  jwt = moduleRef.get(JwtService);
  await versions.publish(await versions.stage(readMetadata(), 'seed'), 'seed');
});
afterAll(() => app.close());

describe('screen editor routes (F6-1)', () => {
  it('needs a signed-in admin: 401 without a token, 403 for a non-admin, even with a broken body', async () => {
    expect((await call('GET', `${S}/lead/detail`)).status).toBe(401);
    const user = token('u1', ['config.read', 'lead.read']);
    expect((await call('GET', `${S}/lead/detail`, user)).status).toBe(403);
    expect((await call('POST', `${S}/lead/detail`, user, { nonsense: true })).status).toBe(403);
    expect((await call('GET', `${S}/lead/detail/versions/1/files`, user)).status).toBe(403);
    expect((await call('POST', `${S}/lead/detail`, token('p', ['config.publish.scope']), {})).status).toBe(403);
  });

  it('lists the objects, screens and workflows the editors can open (admins only)', async () => {
    expect((await call('GET', S, token('u1', ['lead.read']))).status).toBe(403);
    const r = await call('GET', `${S}?locale=en-US`, token('ad', ADMIN));
    expect(r.status).toBe(200);
    expect(r.body.objects.find((o: any) => o.object === 'lead')).toMatchObject({ workflow: true, label: 'Lead' });
  });

  it('reads the screen, the UI model and the base version; unknown screen 404', async () => {
    const r = await call('GET', `${S}/lead/detail?locale=en-US`, token('ca', COMPANY_ADMIN));
    expect(r.status).toBe(200);
    expect(r.body.entry).toEqual(readJson(readMetadata(), DETAIL));
    expect(r.body.publishedVersionId).toBe((await published()).id);
    expect(r.body.canPublish).toBe(false);
    expect(r.body.ui.locale).toBe('en-US');
    expect((await call('GET', `${S}/lead/nope`, token('ad', ADMIN))).status).toBe(404);
  });

  it('refuses a bad body (400), a locked change (422 with refusals), a stale base (409); stages nothing', async () => {
    const ad = token('ad', ADMIN);
    const m = (await call('GET', `${S}/lead/detail`, ad)).body;
    const before = (await published()).id;
    expect((await call('POST', `${S}/lead/detail`, ad, { screen: m.entry })).body.error).toBe('BAD_BASE_VERSION');
    expect((await call('POST', `${S}/lead/detail`, ad, { screen: m.entry, baseVersionId: m.publishedVersionId, extra: 1 })).status).toBe(400);
    const locked = structuredClone(m.entry);
    locked.fields.fields.find((f: any) => f.key === 'updated_at').readOnly = false;
    const r = await call('POST', `${S}/lead/detail`, ad, { screen: locked, baseVersionId: m.publishedVersionId });
    expect(r.status).toBe(422);
    expect(r.body.error).toBe('SCREEN_EDIT_NOT_ALLOWED');
    expect(r.body.details).toEqual([{ path: 'fields/fields[updated_at]', reason: 'FIELD_LOCKED' }]);
    expect((await call('POST', `${S}/lead/detail`, ad, { screen: m.entry, baseVersionId: m.publishedVersionId + 100 })).status).toBe(409);
    expect((await published()).id).toBe(before);
  });

  it('stages a move; the files route returns the changed screen; a company admin cannot publish; the admin can, then rolls back', async () => {
    const ad = token('ad', ADMIN), ca = token('ca', COMPANY_ADMIN);
    const m = (await call('GET', `${S}/lead/detail`, ca)).body;
    const edited = structuredClone(m.entry);
    Object.assign(edited.fields.fields.find((f: any) => f.key === 'phone'), { sectionId: 'region', order: 9 });
    const staged = await call('POST', `${S}/lead/detail`, ca, { screen: edited, baseVersionId: m.publishedVersionId, note: 'phone' });
    expect(staged.status).toBe(201);
    const id = staged.body.id;
    const files = await call('GET', `${S}/lead/detail/versions/${id}/files`, ca);
    expect(files.body.files.length).toBeGreaterThan(0);
    expect(files.body.files.every((f: any) => isDetail(f.path))).toBe(true);
    expect((await call('POST', `${V}/${id}/publish`, ca)).status).toBe(403);
    expect((await call('POST', `${V}/${id}/publish`, ad))).toMatchObject({ status: 200, body: { id, status: 'published' } });
    const phone = (f: any) => readJson(f.files, DETAIL).fields.fields.find((x: any) => x.key === 'phone').sectionId;
    expect(phone(await published())).toBe('region');
    expect((await call('POST', `${V}/rollback`, ad)).status).toBe(200);
    expect(phone(await published())).toBe('info');
  });

  it('a version staged on a base that is no longer published is refused at publish (409 STALE_BASE); the workflow editor too', async () => {
    const ad = token('ad', ADMIN);
    const m = (await call('GET', `${S}/lead/detail`, ad)).body;
    const wf = (await call('GET', `${W}/lead`, ad)).body;
    const screen = (await call('POST', `${S}/lead/detail`, ad, { screen: m.entry, baseVersionId: m.publishedVersionId })).body.id;
    const flow = (await call('POST', `${W}/lead`, ad, { workflow: wf.workflow, baseVersionId: wf.publishedVersionId })).body.id;
    await versions.publish(await versions.stage(readMetadata(), 'seed'), 'seed');
    for (const id of [screen, flow]) expect((await call('POST', `${V}/${id}/publish`, ad))).toMatchObject({ status: 409, body: { error: 'STALE_BASE' } });
    expect((await call('POST', `${W}/lead`, ad, { workflow: wf.workflow, baseVersionId: wf.publishedVersionId })).status).toBe(409);
    expect((await call('POST', `${W}/lead`, ad, { workflow: wf.workflow, baseVersionId: 'x' })).status).toBe(400);
  });
});
