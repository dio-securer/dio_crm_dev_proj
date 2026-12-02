// F10-7: the admin view switch in the top bar, "edit this screen" on an engine work screen and the way back from an editor.
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, describe, expect, it } from 'vitest';
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import ko from '../../i18n/locales/ko-KR/common.json';
import en from '../../i18n/locales/en-US/common.json';
import { AdminActions } from '../../ui/AppShell';

const render = (on: boolean, pathname: string) => renderToStaticMarkup(<MemoryRouter><AdminActions admin={{ on, toggle: () => undefined }} pathname={pathname} /></MemoryRouter>);

describe('admin view actions (F10-7)', () => {
  beforeAll(async () => {
    await i18n.use(initReactI18next).init({ resources: { 'ko-KR': { translation: ko }, 'en-US': { translation: en } }, lng: 'en-US', interpolation: { escapeValue: false } });
  });

  it('the switch names the view it goes to, and is pressed in admin mode', () => {
    expect(render(false, '/')).toMatch(/aria-pressed="false"[^>]*data-admin-switch="true">Admin view</);
    expect(render(true, '/')).toMatch(/aria-pressed="true"[^>]*data-admin-switch="true">Work view</);
  });

  it('a work screen offers its screen editor; an editor offers the way back; other pages offer neither', () => {
    expect(render(false, '/engine/lead/3')).toMatch(/<a [^>]*data-admin-edit[^>]*href="\/engine-admin\/screens\/lead\/detail"[^>]*>Edit this screen<\/a>/);
    expect(render(true, '/engine-admin/screens/lead/detail')).toMatch(/<a [^>]*data-admin-back[^>]*href="\/engine\/lead"[^>]*>Back to the work screen<\/a>/);
    const plain = render(true, '/accounts');
    expect(plain).not.toContain('data-admin-edit');
    expect(plain).not.toContain('data-admin-back');
  });
});
