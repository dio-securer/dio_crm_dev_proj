// F8-2 over HTTP: the field editor's object list, read, stage and changed-files routes are admin work (config.edit); a
// refused change is 422 with its refusals, a stale base 409; a published new field is then written through the engine.
// Memory version store, real AuthGuard. Synthetic.
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AdminVersions, FieldAdmin, MetadataVersions, RuleAdmin, ScreenAdmin, WorkflowAdmin, memoryVersionStore } from '@dio-crm/engine';
import { env } from '../../config/env';
import { AuthGuard } from '../../security/security';
import { readMetadata } from '../../../test/support/engine-fixture';
import { MetadataAdmin } from './metadata-admin';
import { MetadataAdminController, MetadataAdminService, MetadataFieldController } from './metadata-admin.controller';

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
const V = '/api/engine/metadata/versions', F = '/api/engine/metadata/fields';
const published = async () => (await versions.published())!;
const L = (ko: string, en: string) => ({ 'ko-KR': ko, 'en-US': en });

beforeAll(async () => {
  versions = new MetadataVersions(memoryVersionStore());
  const admin = new MetadataAdmin(new AdminVersions(versions), new WorkflowAdmin(versions), new ScreenAdmin(versions), new RuleAdmin(versions), new FieldAdmin(versions));
  const moduleRef = await Test.createTestingModule({ imports: [JwtModule.register({})], controllers: [MetadataAdminController, MetadataFieldController], providers: [AuthGuard, MetadataAdminService] })
    .overrideProvider(MetadataAdminService).useValue({ admin }).compile();
  app = moduleRef.createNestApplication();
  await app.listen(0);
  base = await app.getUrl();
  jwt = moduleRef.get(JwtService);
  await versions.publish(await versions.stage(readMetadata(), 'seed'), 'seed');
});
afterAll(async () => { await app?.close(); });

describe('field editor routes (F8-2)', () => {
  it('lists objects and reads fields for admins only (401 without a token, 403 without config.edit)', async () => {
    expect((await call('GET', `${F}/lead`)).status).toBe(401);
    expect((await call('GET', `${F}/lead`, token('u', ['config.publish.scope']))).status).toBe(403);
    expect((await call('GET', `${F}?locale=en-US`, token('a', ADMIN))).body.objects.some((o: { object: string }) => o.object === 'lead')).toBe(true);
    const r = await call('GET', `${F}/lead?locale=en-US`, token('a', ADMIN));
    expect(r.status).toBe(200);
    expect(r.body.fields.find((f: { key: string }) => f.key === 'status').workflowState).toBe(true);
    expect(r.body.publishedVersionId).toBe((await published()).id);
    expect((await call('GET', `${F}/nothing`, token('a', ADMIN))).status).toBe(404);
  });

  it('stages, lists the changed files, and refuses wrong bodies, refusals and a stale base', async () => {
    const admin = token('a', ADMIN), baseVersionId = (await published()).id;
    expect((await call('POST', `${F}/lead`, admin, { changes: [], baseVersionId, extra: 1 })).body.error).toBe('BAD_FIELDS');
    expect((await call('POST', `${F}/lead`, admin, { changes: [{ op: 'hide', key: 'keyman_school' }] })).body.error).toBe('BAD_BASE_VERSION');
    const refused = await call('POST', `${F}/lead`, admin, { changes: [{ op: 'hide', key: 'hospital_name' }], baseVersionId });
    expect(refused).toMatchObject({ status: 422, body: { error: 'FIELD_EDIT_NOT_ALLOWED', details: [{ reason: 'REQUIRED_HIDE', path: 'changes[#0]' }] } });
    expect((await call('POST', `${F}/lead`, token('u', ['config.publish.scope']), { changes: [{ op: 'hide', key: 'keyman_school' }], baseVersionId })).status).toBe(403);
    const ok = await call('POST', `${F}/lead`, admin, { changes: [{ op: 'add', field: { key: 'f8_note', type: 'text' }, labels: L('k', 'Note'), place: [{ screen: 'detail', section: 'info' }] }], baseVersionId, note: 'n' });
    expect(ok.status).toBe(201);
    expect(ok.body.notes).toEqual([]);
    const files = await call('GET', `${F}/lead/versions/${ok.body.id}/files`, admin);
    expect(files.body.files.map((f: { path: string }) => f.path)).toEqual(['metadata/objects/lead/fields/02.json', 'metadata/objects/lead/screens/detail/03.json', 'metadata/terms/en-US/lead.json', 'metadata/terms/ko-KR/lead.json']);
    expect((await call('POST', `${V}/${ok.body.id}/publish`, admin, {})).status).toBe(200);
    expect((await call('POST', `${F}/lead`, admin, { changes: [{ op: 'hide', key: 'keyman_school' }], baseVersionId })).status).toBe(409);
  });
});
