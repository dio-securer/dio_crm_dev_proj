// F15-4 and F15-6: file kinds, previous versions and sharing in the file section; the ERP return slips of an account.
import { describe, expect, it, vi } from 'vitest';
import { FileList } from './FileList';
import { ErpReturnList, showErpReturns } from './ErpReturnList';
import type { FileItem } from './types';
import { uiModel } from './testing/fixtures';
import { all, html } from './testing/render';

const kinds = [{ code: 'SIGNED_CONTRACT', label: 'Signed contract' }, { code: 'OTHER', label: 'Other file' }];
const contract = { ...uiModel('account'), files: { enabled: true as const, latest: true as const, kinds } };
const item = (id: string, more: Partial<FileItem> = {}): FileItem =>
  ({ id, name: `f${id}.pdf`, size: 10, contentType: 'application/pdf', uploadedAt: '2026-12-10T05:02:00.000Z', uploadedBy: 'u1', canDelete: false, ...more });
const handlers = { onPick: vi.fn(), onDownload: vi.fn(), onDelete: vi.fn(), onAsk: vi.fn(), onCancel: vi.fn(), onShare: vi.fn(), onKind: vi.fn() };

describe('file kinds, previous versions and sharing (F15-4)', () => {
  it('offers the kinds before upload, labels each file, counts per kind and folds the previous versions', () => {
    const page = { enabled: true, canUpload: true, items: [item('2', { kind: 'SIGNED_CONTRACT' })], previous: [item('1', { kind: 'SIGNED_CONTRACT', supersededAt: '2026-12-10T06:00:00.000Z' })],
      kinds: { SIGNED_CONTRACT: 1 }, canShare: true };
    const markup = html(<FileList model={contract} page={page} {...handlers} />);
    expect(markup).toContain('data-file-kind-pick');
    expect(all(markup, /<option value="([A-Z_]+)"/g)).toEqual(['SIGNED_CONTRACT', 'OTHER']);
    expect(markup).toContain('data-kind-count="SIGNED_CONTRACT"');
    expect(markup).toContain('data-file-previous');
    expect(all(markup, /data-file="(\d+)"/g)).toEqual(['2', '1']);
    expect(all(markup, /data-file-share="(\d+)"/g)).toEqual(['2']);
  });

  it('has no share button on a record that may not be shared or without the host method', () => {
    const page = { enabled: true, canUpload: false, items: [item('1')], canShare: false };
    expect(html(<FileList model={contract} page={page} {...handlers} />)).not.toContain('data-file-share');
    const { onShare: _s, ...noShare } = handlers;
    expect(html(<FileList model={contract} page={{ ...page, canShare: true }} {...noShare} />)).not.toContain('data-file-share');
  });
});

describe('ERP return slips (F15-6)', () => {
  const texts = { 'account.text.erp.title': 'ERP returns', 'account.text.erp.note': 'Add a note', 'account.text.erp.open': 'Open record', 'account.text.erp.noCode': 'No ERP code' };
  const model = { ...uiModel('account'), texts: { ...uiModel('account').texts, ...texts } };
  const slip = (movNo: string, recordId?: string) => ({ movNo, outDate: '2026-12-01', kindName: 'Return', payName: 'Refund', currency: 'KRW', lines: 2, quantity: '-4', amount: '-2000.5', ...(recordId ? { recordId } : {}) });

  it('shows when the host reads slips and the settings name the section', () => {
    expect(showErpReturns({}, model)).toBe(false);
    expect(showErpReturns({ erpReturns: async () => ({ enabled: true, erpCode: 'C1', items: [] }) }, uiModel('account'))).toBe(false);
    expect(showErpReturns({ erpReturns: async () => ({ enabled: true, erpCode: 'C1', items: [] }) }, model)).toBe(true);
  });

  it('lists the slips with a note link, or the record link once there is one, and the lines of the open slip', () => {
    const markup = html(<ErpReturnList model={model} slips={[slip('R2'), slip('R1', '9')]} open="R1" lines={[{ seq: 1, itemCode: 'I1', model: 'M1', itemName: 'Implant', quantity: '-2', amount: '-1000' }]}
      onOpen={vi.fn()} onNote={vi.fn()} />);
    expect(all(markup, /data-erp-slip="(R\d)"/g)).toEqual(['R2', 'R1']);
    expect(markup).toContain('Add a note');
    expect(markup).toContain('Open record');
    expect(markup).toContain('data-erp-lines="R1"');
    expect(markup).toContain('Implant');
  });

  it('says when the account has no ERP code', () => {
    expect(html(<ErpReturnList model={model} slips={[]} noCode onOpen={vi.fn()} onNote={vi.fn()} />)).toContain('No ERP code');
  });
});
