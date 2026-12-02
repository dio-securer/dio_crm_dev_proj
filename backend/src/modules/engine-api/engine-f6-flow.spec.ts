// The F6 real-database check's flow (scripts/meta-db/run-f6-check.mjs) on the memory version store (the SQL adapter's
// base_id is covered by crm-meta-version-store.spec.ts): read, refuse a read-only change, stage a placement change with a new section, changed files, STALE_BASE after
// another publish, stage again on the new base, publish, the new placement in the UI model, roll back. SYNTHETIC.
import { AdminVersions, MetadataVersions, ScreenAdmin, memoryVersionStore } from '@dio-crm/engine';
import { readJson, readMetadata } from '../../../test/support/engine-fixture';

const ADMIN = { userId: 'f6', permissions: ['config.edit', 'config.publish.scope'] };
const DETAIL = 'metadata/objects/lead/screens/detail.json';

describe('F6 flow (synthetic twin of run-f6-check.mjs)', () => {
  it('stages only placement, keeps the base, refuses a stale publish, publishes and rolls back', async () => {
    const versions = new MetadataVersions(memoryVersionStore());
    await versions.publish(await versions.stage(readMetadata(), 'seed'), 'seed');
    const screens = new ScreenAdmin(versions), admin = new AdminVersions(versions);
    const m = await screens.read('lead', 'detail', ADMIN, 'ko-KR');
    const base = m.publishedVersionId, repoDetail = readJson(readMetadata(), DETAIL);
    expect(m.entry).toEqual(repoDetail);
    await expect(screens.read('lead', 'detail', { userId: 'x', permissions: ['config.publish.scope'] })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    const field = (e: any, k: string) => e.fields.fields.find((f: any) => f.key === k);
    const locked = structuredClone(m.entry);
    field(locked, 'updated_at').readOnly = false;
    await expect(screens.stage('lead', 'detail', { screen: locked, baseVersionId: base }, ADMIN)).rejects.toMatchObject({ code: 'SCREEN_EDIT_NOT_ALLOWED', refusals: [{ path: 'fields/fields[updated_at]', reason: 'FIELD_LOCKED' }] });
    const edited = structuredClone(m.entry);
    Object.assign(field(edited, 'phone'), { sectionId: 'region', order: 0 });
    field(edited, 'business_no').visible = false;
    edited.screen.sections.push({ id: 'f6_check', tabId: 'basic', titleKey: 'lead.section.f6_check', order: 9, columns: 1 });
    Object.assign(field(edited, 'sigungu'), { sectionId: 'f6_check', order: 0 });
    const newLabels = [{ key: 'lead.section.f6_check', 'ko-KR': 'F6 check (ko)', 'en-US': 'F6 check' }];
    const first = await screens.stage('lead', 'detail', { screen: edited, newLabels, baseVersionId: base, note: 'F6 check' }, ADMIN);
    expect((await versions.version(first))!.baseId).toBe(base);
    const changed = (await screens.changedFiles('lead', 'detail', first, ADMIN)).map(f => f.path);
    expect(changed.slice(-2)).toEqual(['metadata/terms/ko-KR/lead.json', 'metadata/terms/en-US/lead.json']);
    expect(changed.slice(0, -2).every(p => p.startsWith('metadata/objects/lead/screens/detail/'))).toBe(true);
    const between = (await admin.publish(await versions.stage((await versions.published())!.files, 'f6'), ADMIN)).id;
    await expect(admin.publish(first, ADMIN)).rejects.toMatchObject({ code: 'STALE_BASE' });
    expect((await versions.version(first))!.status).toBe('staging');
    await expect(screens.stage('lead', 'detail', { screen: edited, newLabels, baseVersionId: base }, ADMIN)).rejects.toMatchObject({ code: 'STALE_BASE' });
    await admin.publish(await screens.stage('lead', 'detail', { screen: edited, newLabels, baseVersionId: between }, ADMIN), ADMIN);
    for (const [locale, title] of [['ko-KR', 'F6 check (ko)'], ['en-US', 'F6 check']]) {
      const ui = (await screens.read('lead', 'detail', ADMIN, locale)).ui.screens.find(s => s.key === 'detail')!;
      expect([ui.fields.find(f => f.key === 'phone')!.sectionId, ui.fields.find(f => f.key === 'business_no')!.visible, ui.fields.find(f => f.key === 'sigungu')!.sectionId, ui.sections.find(s => s.id === 'f6_check')?.title])
        .toEqual(['region', false, 'f6_check', title]);
    }
    expect((await admin.rollback(ADMIN)).id).toBe(between);
    expect(readJson((await versions.published())!.files, DETAIL)).toEqual(repoDetail);
  });
});
