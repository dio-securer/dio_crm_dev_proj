// F7-4 over HTTP: the rule editor's read, stage and changed-files routes are admin work (config.edit); a refused edit is
// 422 with its refusals, a loosening rule 422 with E01, a stale base 409; a published rule then refuses a save. Memory
// version store, real AuthGuard. Synthetic.
import { INestApplication } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { AdminVersions, MetadataVersions, RuleAdmin, ScreenAdmin, WorkflowAdmin, memoryVersionStore } from '@dio-crm/engine';
import { env } from '../../config/env';
import { AuthGuard } from '../../security/security';
import { readMetadata } from '../../../test/support/engine-fixture';
import { MetadataAdmin } from './metadata-admin';
import { MetadataAdminController, MetadataAdminService, MetadataRuleController } from './metadata-admin.controller';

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
const V = '/api/engine/metadata/versions', R = '/api/engine/metadata/rules';
const published = async () => (await versions.published())!;

beforeAll(async () => {
  versions = new MetadataVersions(memoryVersionStore());
  const admin = new MetadataAdmin(new AdminVersions(versions), new WorkflowAdmin(versions), new ScreenAdmin(versions), new RuleAdmin(versions));
  const moduleRef = await Test.createTestingModule({ imports: [JwtModule.register({})], controllers: [MetadataAdminController, MetadataRuleController], providers: [AuthGuard, MetadataAdminService] })
    .overrideProvider(MetadataAdminService).useValue({ admin }).compile();
  app = moduleRef.createNestApplication();
  await app.listen(0);
  base = await app.getUrl();
  jwt = moduleRef.get(JwtService);
  await versions.publish(await versions.stage(readMetadata(), 'seed'), 'seed');
});
afterAll(async () => { await app?.close(); });

const OFF = { id: 'needs_no', trigger: 'ACTION', condition: { op: 'isEmpty', field: 'business_no' }, effects: [{ target: 'convert', actionEnabled: false }], errorKey: 'lead.rule.needs_no' };
const MSG = { 'lead.rule.needs_no': { 'ko-KR': 'No number (ko)', 'en-US': 'No number' } };

describe('rule editor routes (F7-4)', () => {
  it('reads the rules for admins only (401 without a token, 403 without config.edit)', async () => {
    expect((await call('GET', `${R}/lead`)).status).toBe(401);
    expect((await call('GET', `${R}/lead`, token('u', ['config.publish.scope']))).status).toBe(403);
    const r = await call('GET', `${R}/lead?locale=en-US`, token('a', ADMIN));
    expect(r.status).toBe(200);
    expect(r.body.rules.map((x: { id: string }) => x.id)).toEqual(['converted_lock', 'keyman_name']);
    expect(r.body.publishedVersionId).toBe((await published()).id);
  });

  it('stages, lists the changed files, and refuses wrong bodies, refusals, loosening and a stale base', async () => {
    const admin = token('a', ADMIN), baseVersionId = (await published()).id;
    const current = (await call('GET', `${R}/lead`, admin)).body.rules;
    expect((await call('POST', `${R}/lead`, admin, { rules: current, baseVersionId, extra: 1 })).body.error).toBe('BAD_RULES');
    const missing = await call('POST', `${R}/lead`, admin, { rules: [...current, OFF], baseVersionId });
    expect(missing).toMatchObject({ status: 422, body: { error: 'RULE_EDIT_NOT_ALLOWED', details: [{ reason: 'MESSAGE_MISSING' }] } });
    const loose = await call('POST', `${R}/lead`, admin, { rules: [...current, { ...OFF, effects: [{ target: 'convert', actionEnabled: true }] }], messages: MSG, baseVersionId });
    expect(loose.status).toBe(422);
    expect(loose.body.details.map((i: { code: string }) => i.code)).toContain('E01_RULE_LOOSENS');
    const ok = await call('POST', `${R}/lead`, admin, { rules: [...current, OFF], messages: MSG, baseVersionId, note: 'n' });
    expect(ok.status).toBe(201);
    const files = await call('GET', `${R}/lead/versions/${ok.body.id}/files`, admin);
    expect(files.body.files.map((f: { path: string }) => f.path)).toEqual(['metadata/objects/lead/rules.json', 'metadata/terms/ko-KR/lead.json', 'metadata/terms/en-US/lead.json']);
    expect((await call('POST', `${V}/${ok.body.id}/publish`, admin, {})).status).toBe(200);
    expect((await call('POST', `${R}/lead`, admin, { rules: current, baseVersionId })).status).toBe(409);
  });
});
