// F4-5: the workflow table editor renders the map from the server's editor model; texts come from i18n (G04).
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';

// The shared condition input (AdvancedDesigner) touches the browser window when its module loads; the server-side render
// here replaces it with a marker that shows which condition it was given.
vi.mock('../AdvancedDesigner', () => ({ ConditionEditor: ({ value }: { value: unknown }) => <span data-condition={JSON.stringify(value)} /> }));
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import ko from '../../i18n/locales/ko-KR/common.json';
import { WorkflowEditor } from './WorkflowEditor';
import type { EditorModel } from './workflow-model';

const model = (canPublish: boolean, extra: Partial<EditorModel> = {}): EditorModel => ({
  object: 'lead', canPublish,
  states: [{ code: 'NEW', label: 'New' }, { code: 'FIRST_VISIT', label: 'First visit' }],
  actions: [{ key: 'to_first_visit', label: 'To first visit' }],
  fields: [{ key: 'status', type: 'enum', label: 'Status' }],
  workflow: { enabled: true, entity: 'lead', startState: 'NEW', states: ['NEW', 'FIRST_VISIT'], transitions: [{ from: 'NEW', to: 'FIRST_VISIT', actionKey: 'to_first_visit', guard: { op: 'eq', field: 'status', value: 'NEW' } }] },
  ...extra,
});
const none = async () => ({ id: 1 });
const render = (m: EditorModel) => renderToStaticMarkup(<WorkflowEditor model={m} stage={async () => ({ ok: true, id: 1 })} publish={none} rollback={none} />);

describe('workflow table editor (F4-5)', () => {
  beforeAll(async () => { await i18n.use(initReactI18next).init({ resources: { 'ko-KR': { translation: ko } }, lng: 'ko-KR', interpolation: { escapeValue: false } }); });

  it('shows states from the code group, the start state, the transition table and the read-only diagram', () => {
    const html = render(model(false));
    expect(html).toContain('data-state="NEW"');
    expect(html).toContain('data-transition="0"');
    expect(html).toContain('To first visit');
    expect(html).toContain('data-workflow="diagram"');
    expect(html).toContain('data-arrow="NEW-&gt;FIRST_VISIT"');
    expect(html).toContain('data-workflow-stage');
    expect(html).toContain('data-condition="{&quot;op&quot;:&quot;eq&quot;,&quot;field&quot;:&quot;status&quot;,&quot;value&quot;:&quot;NEW&quot;}"');
    expect(html).toContain(i18n.t('workflowEditor.transitions'));
  });

  it('hides roll back (and publish) from those who may not publish', () => {
    expect(render(model(false))).not.toContain('data-workflow-rollback');
    expect(render(model(true))).toContain('data-workflow-rollback');
    expect(render(model(true))).not.toContain('data-workflow-publish');
  });

  it('says so when the object has no state codes or no actions to choose', () => {
    expect(render(model(false, { states: [] }))).toContain(i18n.t('workflowEditor.noStates'));
    expect(render(model(false, { actions: [] }))).toContain(i18n.t('workflowEditor.noActions'));
  });
});
