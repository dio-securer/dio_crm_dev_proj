// F14-6: the file section of a record's detail screen: the list, what each user may do, refusals per file, the
// delete confirmation and the event list. The panel shows nothing without the host's file methods or the object flag.
import { describe, expect, it, vi } from 'vitest';
import { FileList, fileSize, showFiles } from './FileList';
import type { FileItem } from './types';
import { uiModel } from './testing/fixtures';
import { all, hostElements, html } from './testing/render';

const account = { ...uiModel('account'), files: { enabled: true as const } };
const item = (id: string, more: Partial<FileItem> = {}): FileItem =>
  ({ id, name: `scan${id}.pdf`, size: 2_400_000, contentType: 'application/pdf', uploadedAt: '2026-12-09T05:02:00.000Z', uploadedBy: 'u1', canDelete: true, ...more });
const page = { enabled: true, canUpload: true, accept: ['pdf', 'heic'], maxBytes: 1024, items: [item('1'), item('2', { canDelete: false, uploadedBy: 'u2' })] };
const handlers = { onPick: vi.fn(), onDownload: vi.fn(), onDelete: vi.fn(), onAsk: vi.fn(), onCancel: vi.fn(), onEvents: vi.fn() };

describe('record files on the detail screen (F14-6)', () => {
  it('shows only when the host can list files and the object has them on or the record already has some', () => {
    expect(showFiles({}, account)).toBe(false);
    expect(showFiles({ files: async () => page }, uiModel('account'))).toBe(false);
    expect(showFiles({ files: async () => page }, account)).toBe(true);
  });

  it('lists name, size, uploader and time, with download for all, delete only where allowed, and the upload button', () => {
    const markup = html(<FileList model={account} page={page} {...handlers} />);
    expect(all(markup, /data-file="(\d+)"/g)).toEqual(['1', '2']);
    expect(markup).toContain('scan1.pdf');
    expect(markup).toContain('2.3 MB');
    expect(markup).toContain('2026-12-09 05:02');
    expect(all(markup, /data-file-download="(\d+)"/g)).toEqual(['1', '2']);
    expect(all(markup, /data-file-delete="(\d+)"/g)).toEqual(['1']);
    expect(markup).toContain('data-file-upload');
    expect(markup).toMatch(/<input[^>]*type="file"[^>]*multiple=""[^>]*accept="[^"]*\.pdf[^"]*\.heic/);
    expect(markup).toContain('Files');
  });

  it('has no upload button when uploads are closed, and says so when empty', () => {
    const markup = html(<FileList model={account} page={{ enabled: false, canUpload: false, items: [] }} {...handlers} />);
    expect(markup).not.toContain('data-file-upload');
    expect(markup).toContain('No files yet.');
  });

  it('asks before deleting and shows each refused upload with its reason', () => {
    const markup = html(<FileList model={account} page={page} {...handlers} confirm="1" failures={[{ name: 'virus.exe', code: 'FILE_TYPE' }, { name: 'big.pdf', code: 'FILE_TOO_LARGE' }]} />);
    expect(markup).toContain('data-file-confirm="1"');
    expect(markup).toContain('Delete this file?');
    expect(markup).toContain('virus.exe');
    expect(markup).toContain('This kind of file cannot be attached.');
    expect(markup).toContain('The file is too large.');
    const yes = hostElements(<FileList model={account} page={page} {...handlers} confirm="1" />).find(e => e.props['data-file-delete-yes'] === '1')!;
    (yes.props.onClick as () => void)();
    expect(handlers.onDelete).toHaveBeenCalledWith('1');
  });

  it('shows the events with their kind', () => {
    const events = [{ fileId: '1', name: 'scan1.pdf', kind: 'DOWNLOAD' as const, at: '2026-12-10T09:30:00.000Z', by: 'u3' }];
    const markup = html(<FileList model={account} page={page} {...handlers} events={events} />);
    expect(markup).toContain('data-file-events');
    expect(markup).toContain('Downloaded');
    expect(markup).toContain('2026-12-10 09:30');
  });

  it('writes sizes in B, KB and MB', () => {
    expect([fileSize(500), fileSize(180 * 1024), fileSize(3_250_000)]).toEqual(['500 B', '180 KB', '3.1 MB']);
  });
});
