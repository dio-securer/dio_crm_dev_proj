// F12-3, F12-4 over HTTP: the menu editor's index, preview, stage and changed-files routes are admin work (config.edit);
// a refused change is 422 with its refusals, a stale base 409, a wrong body or query 400; after publish the menu has the
// change. Memory version store, real AuthGuard. Synthetic.
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AdminVersions, MenuAdmin, MetadataVersions, buildMenu, loadRuntimeModel, memoryVersionStore } from '@dio-crm/engine';
import { env } from '../../config/env';
import { AuthGuard } from '../../security/security';
import { readMetadata } from '../../../test/support/engine-fixture';
import { MetadataAdmin } from './metadata-admin';
import { MetadataAdminController, MetadataAdminService } from './metadata-admin.controller';
import { MetadataMenuController } from './metadata-menu.controller';

let app: INestApplication;
let base = '';
let jwt: JwtService;
let versions: MetadataVersions;
const token = (publicId: string, permissions: string[] = []) =>
  jwt.sign({ sub: 1, publicId, loginId: publicId, name: publicId, companyId: -1, companyCode: 'TEST1', roles: [], permissions, scope: 'SELF' }, { secret: env.JWT_ACCESS_SECRET });
async function call(method: string, path: string, auth?: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const ADMIN = ['config.edit', 'config.publish.scope'];
const M = '/api/engine/metadata/menu', V = '/api/engine/metadata/versions';

beforeAll(async () => {
  versions = new MetadataVersions(memoryVersionStore());
  const admin = new MetadataAdmin(new AdminVersions(versions));
  const moduleRef = await Test.createTestingModule({ imports: [JwtModule.register({})], controllers: [MetadataAdminController, MetadataMenuController], providers: [AuthGuard, MetadataAdminService] })
    .overrideProvider(MetadataAdminService).useValue({ admin, menu: new MenuAdmin(versions) }).compile();
  app = moduleRef.createNestApplication();
  await app.listen(0);
  base = await app.getUrl();
  jwt = moduleRef.get(JwtService);
  await versions.publish(await versions.stage(readMetadata({ security: true }), 'seed'), 'seed');
});
afterAll(async () => { await app?.close(); });

describe('menu editor routes (F12-3, F12-4)', () => {
  it('index and preview for admins only; a bad preview query is 400', async () => {
    expect((await call('GET', M)).status).toBe(401);
    expect((await call('GET', M, token('u', ['config.publish.scope']))).status).toBe(403);
    const idx = await call('GET', M, token('ad', ADMIN));
    expect(idx.status).toBe(200);
    expect(idx.body.nodes.find((n: { id: string }) => n.id === 'lead').object).toBe('lead');
    const p = await call('GET', `${M}/preview?role=SALES_REP&companyCode=TEST1&locale=en-US`, token('ad', ADMIN));
    expect(p.status).toBe(200);
    expect(p.body.objects.find((o: { object: string }) => o.object === 'lead').read).toBe(true);
    expect((await call('GET', `${M}/preview?role=SALES_REP&companyCode=x!&locale=en-US`, token('ad', ADMIN))).body.error).toBe('BAD_REQUEST');
  });

  it('stage, refusals, stale base, changed files; after publish the menu has the change', async () => {
    const auth = token('ad', ADMIN);
    const baseVersionId = (await call('GET', M, auth)).body.publishedVersionId;
    expect((await call('POST', M, auth, { changes: [], baseVersionId, extra: 1 })).body.error).toBe('BAD_MENU');
    const refused = await call('POST', M, auth, { changes: [{ op: 'set', id: 'nothing' }], baseVersionId });
    expect(refused.status).toBe(422);
    expect(refused.body.details).toEqual([{ path: '[#0]/id', reason: 'NOT_FOUND', detail: 'nothing' }]);
    const staged = await call('POST', M, auth, { changes: [{ op: 'set', id: 'contact', companyCodes: ['TEST2'] }], baseVersionId, note: 'contact only in -2' });
    expect(staged.status).toBe(201);
    expect((await call('GET', `${M}/versions/${staged.body.id}/files`, auth)).body.files.map((f: { path: string }) => f.path)).toEqual(['metadata/menu.json']);
    expect((await call('POST', `${V}/${staged.body.id}/publish`, auth, {})).status).toBeLessThan(300);
    const model = loadRuntimeModel((await versions.published())!.files).model!;
    const ids = (items: { id: string; children: unknown[] }[]): string[] => items.flatMap(i => [i.id, ...ids(i.children as never)]);
    expect(ids(buildMenu(model, { companyCode: 'TEST1' }, 'ko-KR')!.tree)).not.toContain('contact');
    expect((await call('POST', M, auth, { changes: [{ op: 'set', id: 'ops', active: false }], baseVersionId })).status).toBe(409);
  });
});
