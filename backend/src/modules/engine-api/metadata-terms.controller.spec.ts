// F12-6 over HTTP: the dictionary editor's routes are admin work (config.edit); a list needs a prefix or a search; a refused
// change is 422 with its refusals; after publish the new text is read. Memory version store, real AuthGuard. Synthetic.
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AdminVersions, MetadataVersions, TermAdmin, loadRuntimeModel, memoryVersionStore } from '@dio-crm/engine';
import { env } from '../../config/env';
import { AuthGuard } from '../../security/security';
import { readMetadata } from '../../../test/support/engine-fixture';
import { MetadataAdmin } from './metadata-admin';
import { MetadataAdminController, MetadataAdminService } from './metadata-admin.controller';
import { MetadataTermController } from './metadata-terms.controller';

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
const T = '/api/engine/metadata/terms', V = '/api/engine/metadata/versions';

beforeAll(async () => {
  versions = new MetadataVersions(memoryVersionStore());
  const admin = new MetadataAdmin(new AdminVersions(versions));
  const moduleRef = await Test.createTestingModule({ imports: [JwtModule.register({})], controllers: [MetadataAdminController, MetadataTermController], providers: [AuthGuard, MetadataAdminService] })
    .overrideProvider(MetadataAdminService).useValue({ admin, terms: new TermAdmin(versions) }).compile();
  app = moduleRef.createNestApplication();
  await app.listen(0);
  base = await app.getUrl();
  jwt = moduleRef.get(JwtService);
  await versions.publish(await versions.stage(readMetadata(), 'seed'), 'seed');
});
afterAll(async () => { await app?.close(); });

describe('dictionary editor routes (F12-6)', () => {
  it('index and entries for admins only; a list needs a prefix or a search', async () => {
    expect((await call('GET', T)).status).toBe(401);
    expect((await call('GET', T, token('u', []))).status).toBe(403);
    const idx = await call('GET', T, token('ad', ADMIN));
    expect(idx.body.prefixes.some((p: { prefix: string }) => p.prefix === 'menu')).toBe(true);
    const menu = await call('GET', `${T}/entries?prefix=menu`, token('ad', ADMIN));
    expect(menu.body.entries.find((e: { key: string }) => e.key === 'menu.lead').texts['en-US']).toBe('Leads');
    expect((await call('GET', `${T}/entries`, token('ad', ADMIN))).body.error).toBe('BAD_REQUEST');
  });

  it('stage, refusals, publish; the published model reads the new text', async () => {
    const auth = token('ad', ADMIN);
    const baseVersionId = (await call('GET', T, auth)).body.publishedVersionId;
    const refused = await call('POST', T, auth, { changes: [{ key: 'no.such', texts: { 'en-US': 'x' } }], baseVersionId });
    expect(refused.status).toBe(422);
    expect(refused.body.details[0]).toMatchObject({ reason: 'NOT_FOUND', path: '[#0]/key' });
    const staged = await call('POST', T, auth, { changes: [{ key: 'menu.lead', texts: { 'en-US': 'Prospects' } }], baseVersionId });
    expect(staged.status).toBe(201);
    expect((await call('GET', `${T}/versions/${staged.body.id}/files`, auth)).body.files.map((f: { path: string }) => f.path)).toEqual(['metadata/terms/en-US/menu.json']);
    expect((await call('POST', `${V}/${staged.body.id}/publish`, auth, {})).status).toBeLessThan(300);
    expect(loadRuntimeModel((await versions.published())!.files).model!.term('menu.lead', 'en-US')).toBe('Prospects');
  });
});
