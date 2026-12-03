// F11-5 over HTTP: the version list in pages, the comparison of two versions, and going back to a chosen version. The list
// and the comparison need config.edit; going back needs config.publish.scope, checked before the body is read; a wrong query
// is 400, a version that is not replaced 409. Memory version store, real AuthGuard. Synthetic.
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AdminVersions, MetadataVersions, VersionHistory, memoryVersionStore } from '@dio-crm/engine';
import { env } from '../../config/env';
import { AuthGuard } from '../../security/security';
import { readMetadata } from '../../../test/support/engine-fixture';
import { MetadataAdmin } from './metadata-admin';
import { MetadataAdminController, MetadataAdminService } from './metadata-admin.controller';
import { MetadataHistoryController } from './metadata-history.controller';

let app: INestApplication;
let base = '';
let jwt: JwtService;
let versions: MetadataVersions;
let v1 = 0, v2 = 0;
const token = (publicId: string, permissions: string[] = []) =>
  jwt.sign({ sub: 1, publicId, loginId: publicId, name: publicId, companyId: -1, roles: [], permissions, scope: 'SELF' }, { secret: env.JWT_ACCESS_SECRET });
async function call(method: string, path: string, auth?: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const V = '/api/engine/metadata/versions';
const TERMS = 'metadata/terms/en-US/opportunity.json';

beforeAll(async () => {
  versions = new MetadataVersions(memoryVersionStore());
  const admin = new MetadataAdmin(new AdminVersions(versions));
  const moduleRef = await Test.createTestingModule({ imports: [JwtModule.register({})], controllers: [MetadataAdminController, MetadataHistoryController], providers: [AuthGuard, MetadataAdminService] })
    .overrideProvider(MetadataAdminService).useValue({ admin, history: new VersionHistory(versions) }).compile();
  app = moduleRef.createNestApplication();
  await app.listen(0);
  base = await app.getUrl();
  jwt = moduleRef.get(JwtService);
  v1 = await versions.stage(readMetadata(), 'seed', 'first');
  await versions.publish(v1, 'seed');
  v2 = await versions.stage(readMetadata().map(f => (f.path === TERMS ? { ...f, content: f.content.replace('"Won"', '"Won deal"') } : f)), 'ad', 'rename', v1);
  await versions.publish(v2, 'ad');
});
afterAll(async () => { await app.close(); });

describe('metadata version screen routes (F11-5)', () => {
  it('lists the versions newest first, in pages; config.edit only; a wrong query is 400', async () => {
    const editor = token('ed', ['config.edit']);
    const page = await call('GET', `${V}?limit=1`, editor);
    expect(page.status).toBe(200);
    expect(page.body).toMatchObject({ items: [{ id: v2, status: 'published', note: 'rename', createdBy: 'ad' }], publishedId: v2, canPublish: false, next: v2 });
    expect((await call('GET', `${V}?limit=1&before=${v2}`, editor)).body.items.map((v: { id: number }) => v.id)).toEqual([v1]);
    expect((await call('GET', V, token('x'))).status).toBe(403);
    expect((await call('GET', V)).status).toBe(401);
    for (const q of ['limit=0', 'limit=101', 'limit=x', 'before=0', 'before=a']) expect((await call('GET', `${V}?${q}`, editor)).status).toBe(400);
  });

  it('compares two versions line by line', async () => {
    const r = await call('GET', `${V}/compare?from=${v1}&to=${v2}`, token('ed', ['config.edit']));
    expect(r.status).toBe(200);
    expect(r.body.files.map((f: { path: string }) => f.path)).toEqual([TERMS]);
    expect(r.body.files[0].lines.filter((l: { op: string }) => l.op === '+').length).toBe(1);
    expect((await call('GET', `${V}/compare?from=${v1}`, token('ed', ['config.edit']))).status).toBe(400);
    expect((await call('GET', `${V}/compare?from=${v1}&to=999`, token('ed', ['config.edit']))).status).toBe(404);
  });

  it('goes back to a chosen version as a new published version; publishers only, before the body is read', async () => {
    expect((await call('POST', `${V}/${v1}/restore`, token('ed', ['config.edit']), { wrong: true })).status).toBe(403);
    const pub = token('ad', ['config.edit', 'config.publish.scope']);
    expect((await call('POST', `${V}/${v2}/restore`, pub)).status).toBe(409);
    expect((await call('POST', `${V}/${v1}/restore`, pub, { wrong: true })).status).toBe(400);
    const r = await call('POST', `${V}/${v1}/restore`, pub);
    expect(r.status).toBe(200);
    expect(r.body.status).toBe('published');
    expect((await versions.published())!.files).toEqual((await versions.version(v1))!.files);
  });
});
