// F11-5: the version screen lists the versions with their state, offers the comparison with the published one, and going back
// only for those who may publish and only on a version that was replaced; the comparison shows added and removed lines.
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import ko from '../../i18n/locales/ko-KR/common.json';
import en from '../../i18n/locales/en-US/common.json';
import { VersionDiff } from './VersionDiff';
import { VersionView } from './VersionScreen';
import type { VersionPage } from './version-api';

const page = (canPublish: boolean): VersionPage => ({
  publishedId: 3, canPublish, next: 1, items: [
    { id: 4, status: 'staging', createdBy: 'ad', createdAt: '2026-12-03T01:00:00.000Z', note: 'draft' },
    { id: 3, status: 'published', createdBy: 'ad', createdAt: '2026-12-02T01:00:00.000Z', publishedAt: '2026-12-02T02:00:00.000Z' },
    { id: 2, status: 'superseded', createdBy: 'seed', createdAt: '2026-12-01T01:00:00.000Z', publishedAt: '2026-12-01T02:00:00.000Z' },
  ],
});
const draw = (p: VersionPage) => renderToStaticMarkup(<VersionView page={p} more={async () => undefined} compare={async () => []} restore={async () => 5} />);

describe('version screen (F11-5)', () => {
  beforeAll(async () => {
    await i18n.use(initReactI18next).init({ resources: { 'ko-KR': { translation: ko }, 'en-US': { translation: en } }, lng: 'en-US', interpolation: { escapeValue: false } });
  });

  it('lists the versions with their state; compare with the published one; more pages', () => {
    const html = draw(page(true));
    expect(html).toContain('data-version-row="4"');
    expect(html).toContain('data-published="true"');
    expect(html).toContain(i18n.t('versionScreen.status_superseded'));
    expect(html).toContain('data-version-compare="2"');
    expect(html).not.toContain('data-version-compare="3"');
    expect(html).toContain('data-version-more');
    expect(html).toContain('2026-12-01 02:00');
  });

  it('offers going back only to publishers and only on a replaced version', () => {
    const html = draw(page(true));
    expect(html).toContain('data-version-restore="2"');
    expect(html).not.toContain('data-version-restore="3"');
    expect(html).not.toContain('data-version-restore="4"');
    expect(draw(page(false))).not.toContain('data-version-restore');
  });

  it('shows added and removed lines and folds unchanged ones', () => {
    const html = renderToStaticMarkup(<VersionDiff from={2} to={3} files={[{ path: 'metadata/terms/en-US/lead.json', change: 'changed', lines: [{ op: 'skip', count: 4 }, { op: '-', text: '"a": "Old"' }, { op: '+', text: '"a": "New"' }, { op: '=', text: '}' }] }]} />);
    expect(html).toContain('data-op="-"');
    expect(html).toContain('data-op="+"');
    expect(html).toContain(i18n.t('versionScreen.skipped', { count: 4 }));
    expect(renderToStaticMarkup(<VersionDiff from={2} to={2} files={[]} />)).toContain('data-version-same');
  });

  it('every text key exists in both languages', () => {
    expect(Object.keys(en.versionScreen).sort()).toEqual(Object.keys(ko.versionScreen).sort());
    expect(en.nav.engineVersions && ko.nav.engineVersions).toBeTruthy();
  });
});
