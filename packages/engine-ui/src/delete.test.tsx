// F11: the detail screen's delete button asks once more before deleting, and shows a refusal under the header.
import { describe, expect, it } from 'vitest';
import { DetailView } from './DetailView';
import { uiModel, CONTACT } from './testing/fixtures';
import { html } from './testing/render';

const contact = uiModel('contact');
const noop = () => undefined;

describe('delete on the detail screen (F11)', () => {
  it('shows no delete button without a delete handler, or while the record is locked', () => {
    expect(html(<DetailView model={contact} record={CONTACT} navigate={noop} />)).not.toContain('data-delete');
    expect(html(<DetailView model={contact} record={CONTACT} navigate={noop} editable={false} onDelete={noop} />)).not.toContain('data-delete');
  });

  it('offers the button when it may delete, and shows a refusal text', () => {
    const markup = html(<DetailView model={contact} record={CONTACT} navigate={noop} onDelete={noop} deleteError="still referenced" />);
    expect(markup).toContain('data-delete="true"');
    expect(markup).toContain('still referenced');
  });
});
