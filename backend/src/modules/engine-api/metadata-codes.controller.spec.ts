// F11-4 over HTTP: the code editor's index, group, stage and changed-files routes are admin work (config.edit); a refused
// change is 422 with its refusals, a stale base 409, a wrong body 400; after publish the new value is offered and the value
// turned off is not. Memory version store, real AuthGuard. Synthetic.
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AdminVersions, CodeAdmin, MetadataVersions, loadRuntimeModel, memoryVersionStore } from '@dio-crm/engine';
import { env } from '../../config/env';
import { AuthGuard } from '../../security/security';
import { readMetadata } from '../../../test/support/engine-fixture';
import { MetadataAdmin } from './metadata-admin';
import { MetadataAdminController, MetadataAdminService } from './metadata-admin.controller';
import { MetadataCodeController } from './metadata-codes.controller';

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
const C = '/api/engine/metadata/codes', V = '/api/engine/metadata/versions';
const L = (ko: string, en: string) => ({ 'ko-KR': ko, 'en-US': en });

beforeAll(async () => {
  versions = new MetadataVersions(memoryVersionStore());
  const admin = new MetadataAdmin(new AdminVersions(versions));
  const moduleRef = await Test.createTestingModule({ imports: [JwtModule.register({})], controllers: [MetadataAdminController, MetadataCodeController], providers: [AuthGuard, MetadataAdminService] })
    .overrideProvider(MetadataAdminService).useValue({ admin, codes: new CodeAdmin(versions) }).compile();
  app = moduleRef.createNestApplication();
  await app.listen(0);
  base = await app.getUrl();
  jwt = moduleRef.get(JwtService);
  await versions.publish(await versions.stage(readMetadata(), 'seed'), 'seed');
});
afterAll(async () => { await app?.close(); });

describe('code editor routes (F11-4)', () => {
  it('index and group for admins only', async () => {
    expect((await call('GET', C)).status).toBe(401);
    expect((await call('GET', C, token('u', ['config.publish.scope']))).status).toBe(403);
    const idx = await call('GET', C, token('ad', ADMIN));
    expect(idx.status).toBe(200);
    expect(idx.body.groups.find((g: { key: string }) => g.key === 'lead_status').lock).toBe('workflow');
    const g = await call('GET', `${C}/activity_visit_purpose`, token('ad', ADMIN));
    expect(g.status).toBe(200);
    expect(g.body.values.length).toBeGreaterThan(0);
    expect((await call('GET', `${C}/nope`, token('ad', ADMIN))).status).toBe(404);
  });

  it('stages, refuses, publishes; the published model offers the new value and not the one turned off', async () => {
    const ad = token('ad', ADMIN), group = 'activity_visit_purpose';
    const { body: g } = await call('GET', `${C}/${group}`, ad);
    const first = g.values[0].code;
    const values = [...g.values.map((v: { code: string }) => (v.code === first ? { ...v, active: false } : v)), { code: 'ONLINE_DEMO', labels: L('온라인 시연', 'Online demo') }];
    expect((await call('POST', C, token('u', ['config.publish.scope']), { changes: [], baseVersionId: g.publishedVersionId })).status).toBe(403);
    expect((await call('POST', C, ad, { changes: [], baseVersionId: 'x' })).status).toBe(400);
    const refused = await call('POST', C, ad, { changes: [{ group, values: values.slice(1) }], baseVersionId: g.publishedVersionId });
    expect(refused.status).toBe(422);
    expect(refused.body.details).toEqual([{ path: '[#0]/values', reason: 'OPTION_REMOVED', detail: first }]);
    const staged = await call('POST', C, ad, { changes: [{ group, values }], baseVersionId: g.publishedVersionId, note: 'F11-4' });
    expect(staged.status).toBe(201);
    const files = await call('GET', `${C}/versions/${staged.body.id}/files`, ad);
    expect(files.body.files.map((f: { path: string }) => f.path)).toContain(`metadata/codes/${group}.json`);
    expect((await call('POST', `${V}/${staged.body.id}/publish`, ad)).status).toBe(200);
    const model = loadRuntimeModel((await versions.published())!.files).model!;
    const active = model.codeValues(group).filter(c => c.active).map(c => c.code);
    expect(active).toContain('ONLINE_DEMO');
    expect(active).not.toContain(first);
    expect((await call('POST', C, ad, { changes: [{ group, values }], baseVersionId: g.publishedVersionId })).status).toBe(409);
  });
});
