// F2-7 over HTTP: only admins stage, publish, roll back and discard metadata versions (memory store, real AuthGuard).
import { configureMetadataBody } from '../../ops/metadata-body';
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AdminVersions, MetadataVersions, memoryVersionStore } from '@dio-crm/engine';
import { env } from '../../config/env';
import { AuthGuard } from '../../security/security';
import { readMetadata, editJson } from '../../../test/support/engine-fixture';
import { MetadataAdmin } from './metadata-admin';
import { MetadataAdminController, MetadataAdminService } from './metadata-admin.controller';

let app: INestApplication;
let base = '';
let jwt: JwtService;
const token = (publicId: string, permissions: string[] = []) =>
  jwt.sign({ sub: 1, publicId, loginId: publicId, name: publicId, companyId: -1, roles: [], permissions, scope: 'SELF' }, { secret: env.JWT_ACCESS_SECRET });
async function call(method: string, path: string, auth?: string, body?: unknown) {
  const res = await fetch(`${base}${path}`, { method, headers: { 'content-type': 'application/json', ...(auth ? { authorization: `Bearer ${auth}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
}
const ADMIN = ['config.edit', 'config.publish.scope'];
/** The built-in COMPANY_ADMIN grants: company-scope config.publish only, never config.publish.scope. */
const COMPANY_ADMIN = ['config.edit', 'config.publish'];
const V = '/api/engine/metadata/versions';

beforeAll(async () => {
  const admin = new MetadataAdmin(new AdminVersions(new MetadataVersions(memoryVersionStore())));
  const moduleRef = await Test.createTestingModule({ imports: [JwtModule.register({})], controllers: [MetadataAdminController], providers: [AuthGuard, MetadataAdminService] })
    .overrideProvider(MetadataAdminService).useValue({ admin }).compile();
  app = moduleRef.createNestApplication();
  // As main.ts: the staging route takes the whole metadata folder in one body.
  configureMetadataBody(app, 1024 * 1024);
  await app.listen(0);
  base = await app.getUrl();
  jwt = moduleRef.get(JwtService);
});
afterAll(() => app.close());

describe('metadata versions are admin work', () => {
  it('needs a signed-in user', async () => {
    expect((await call('POST', V, undefined, { files: readMetadata() })).status).toBe(401);
  });

  it('takes the whole repository metadata in one body, and refuses a body over the staging limit with 413', async () => {
    expect(Buffer.byteLength(JSON.stringify({ files: readMetadata({ security: true }) }))).toBeGreaterThan(100 * 1024);
    expect((await call('POST', V, token('admin', ADMIN), { files: readMetadata({ security: true }) })).status).toBe(201);
    const huge = [{ path: 'metadata/terms/en-US/x.json', content: 'x'.repeat(1100 * 1024) }];
    expect(await call('POST', V, token('admin', ADMIN), { files: huge })).toMatchObject({ status: 413, body: { error: 'PAYLOAD_TOO_LARGE' } });
  });

  it('a non-admin gets 403 on stage, publish, rollback and discard, even with a broken body', async () => {
    const user = token('u1', ['config.read', 'account.read']);
    expect((await call('POST', V, user, { files: readMetadata() })).status).toBe(403);
    expect((await call('POST', V, user, { nonsense: true })).status).toBe(403);
    const id = (await call('POST', V, token('ad', ADMIN), { files: readMetadata() })).body.id;
    expect((await call('POST', `${V}/${id}/publish`, user)).status).toBe(403);
    expect((await call('POST', `${V}/${id}/publish`, token('ed', ['config.edit']))).status).toBe(403);
    expect((await call('POST', `${V}/${id}/publish`, token('ca', COMPANY_ADMIN))).status).toBe(403);
    expect((await call('POST', `${V}/rollback`, user)).status).toBe(403);
    expect((await call('POST', `${V}/rollback`, token('ca', COMPANY_ADMIN))).status).toBe(403);
    expect((await call('POST', `${V}/${id}/discard`, user)).status).toBe(403);
  });

  it('an admin stages, publishes and rolls back', async () => {
    const ad = token('ad', ADMIN);
    const v1 = (await call('POST', V, ad, { files: readMetadata() })).body.id;
    expect((await call('POST', `${V}/${v1}/publish`, ad))).toMatchObject({ status: 200, body: { id: v1, status: 'published' } });
    const files = editJson(readMetadata(), 'metadata/terms/en-US/lead.json', d => { d['lead.label'] = 'Prospect'; });
    const v2 = (await call('POST', V, ad, { files, note: 'relabel' })).body.id;
    expect((await call('POST', `${V}/${v2}/publish`, ad)).status).toBe(200);
    expect((await call('POST', `${V}/rollback`, ad))).toMatchObject({ status: 200, body: { id: v1 } });
    expect((await call('POST', `${V}/abc/publish`, ad)).status).toBe(404);
    expect((await call('POST', V, ad, { files: [] })).status).toBe(400);
  });
  describe('acknowledging a widening of access at publish', () => {
    const ACCESS = 'metadata/objects/lead/access.json';
    const full = () => readMetadata({ security: true });
    const narrow = () => editJson(full().filter(f => !f.path.startsWith('metadata/security/org/')), ACCESS, d => { d.rules = d.rules.filter((r: { kind: string }) => r.kind !== 'subtree'); });
    it('refuses the widening, lists it, and publishes only when an admin acknowledges exactly that list', async () => {
      const ad = token('ad', ADMIN);
      const v1 = (await call('POST', V, ad, { files: narrow() })).body.id;
      expect((await call('POST', `${V}/${v1}/publish`, ad)).status).toBe(200);
      const wide = (await call('POST', V, ad, { files: full() })).body.id;
      const refused = await call('POST', `${V}/${wide}/publish`, ad);
      expect(refused).toMatchObject({ status: 422, body: { error: 'INCOMPATIBLE' } });
      const acknowledged = refused.body.widenings;
      expect(acknowledged).toHaveLength(8);
      expect(acknowledged[0]).toEqual({ file: ACCESS, to: { kind: 'subtree', ownerField: 'owner_name' } });
      // A non-admin gets 403 whatever the body is; the body is not read.
      for (const who of [token('u1', ['config.read']), token('ed', ['config.edit']), token('ca', COMPANY_ADMIN)]) {
        expect((await call('POST', `${V}/${wide}/publish`, who, { acknowledged })).status).toBe(403);
        expect((await call('POST', `${V}/${wide}/publish`, who, { acknowledged: 'broken' })).status).toBe(403);
      }
      // A wrong shape, a partial list and an entry that matches nothing are refused.
      for (const body of [{ acknowledged: 'all' }, { acknowledged, force: true }, { force: true }, [acknowledged], { acknowledged: [{ file: ACCESS, to: { kind: 'all' } }, ...acknowledged] }]) {
        expect((await call('POST', `${V}/${wide}/publish`, ad, body))).toMatchObject({ status: 400, body: { error: 'BAD_ACKNOWLEDGEMENT' } });
      }
      const partial = await call('POST', `${V}/${wide}/publish`, ad, { acknowledged: acknowledged.slice(0, 7) });
      expect(partial).toMatchObject({ status: 422, body: { error: 'INCOMPATIBLE' } });
      expect(partial.body.widenings).toEqual([acknowledged[7]]);
      const other = structuredClone(acknowledged);
      other[1].to.companyId = '7';
      expect((await call('POST', `${V}/${wide}/publish`, ad, { acknowledged: other })).status).toBe(400);
      expect((await call('POST', `${V}/${wide}/publish`, ad, { acknowledged }))).toMatchObject({ status: 200, body: { id: wide, status: 'published' } });
      expect((await call('POST', `${V}/rollback`, ad))).toMatchObject({ status: 200, body: { id: v1 } });
    });
    it('F12-7: a rollback back to a wider version is refused until an admin acknowledges exactly that widening', async () => {
      const ad = token('ad', ADMIN);
      const wide = (await call('POST', V, ad, { files: full() })).body.id;
      const acknowledged = (await call('POST', `${V}/${wide}/publish`, ad)).body.widenings;
      expect((await call('POST', `${V}/${wide}/publish`, ad, { acknowledged })).status).toBe(200);
      const back = (await call('POST', V, ad, { files: narrow() })).body.id;
      expect((await call('POST', `${V}/${back}/publish`, ad)).status).toBe(200);
      const refused = await call('POST', `${V}/rollback`, ad);
      expect(refused).toMatchObject({ status: 422, body: { error: 'INCOMPATIBLE' } });
      expect(refused.body.widenings).toEqual(acknowledged);
      expect((await call('POST', `${V}/rollback`, token('ca', COMPANY_ADMIN), { acknowledged })).status).toBe(403);
      expect((await call('POST', `${V}/rollback`, ad, { acknowledged: 'all' }))).toMatchObject({ status: 400, body: { error: 'BAD_ACKNOWLEDGEMENT' } });
      expect((await call('POST', `${V}/rollback`, ad, { acknowledged }))).toMatchObject({ status: 200, body: { id: wide } });
    });
  });
});
