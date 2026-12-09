// The rules of a file attached to a record (F14-3, docs/framework/design/F14-definition.md, decision 6). Pure. The server
// applies them before anything is stored; the screen may apply them first, the server always does again.

interface Kind { type: string; head: (b: Uint8Array) => boolean }
const starts = (b: Uint8Array, at: number, ...xs: number[]) => b.length >= at + xs.length && xs.every((x, i) => b[at + i] === x);
const ascii = (s: string) => [...s].map(c => c.charCodeAt(0));
const ZIP = (b: Uint8Array) => starts(b, 0, 0x50, 0x4b, 0x03, 0x04);
const OLE = (b: Uint8Array) => starts(b, 0, 0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1);
const JPEG = (b: Uint8Array) => starts(b, 0, 0xff, 0xd8, 0xff);
const TIFF = (b: Uint8Array) => starts(b, 0, 0x49, 0x49, 0x2a, 0x00) || starts(b, 0, 0x4d, 0x4d, 0x00, 0x2a);
const HEIF = (b: Uint8Array) => starts(b, 4, ...ascii('ftyp'));
/** Text: no NUL byte in the first bytes read. */
const TEXT = (b: Uint8Array) => b.length > 0 && !b.includes(0);
const OOXML = 'application/vnd.openxmlformats-officedocument.';
const KINDS: Record<string, Kind> = {
  pdf: { type: 'application/pdf', head: b => starts(b, 0, ...ascii('%PDF-')) },
  jpg: { type: 'image/jpeg', head: JPEG }, jpeg: { type: 'image/jpeg', head: JPEG },
  png: { type: 'image/png', head: b => starts(b, 0, 0x89, ...ascii('PNG'), 0x0d, 0x0a, 0x1a, 0x0a) },
  gif: { type: 'image/gif', head: b => starts(b, 0, ...ascii('GIF8')) },
  webp: { type: 'image/webp', head: b => starts(b, 0, ...ascii('RIFF')) && starts(b, 8, ...ascii('WEBP')) },
  heic: { type: 'image/heic', head: HEIF }, heif: { type: 'image/heif', head: HEIF },
  tif: { type: 'image/tiff', head: TIFF }, tiff: { type: 'image/tiff', head: TIFF },
  doc: { type: 'application/msword', head: OLE }, xls: { type: 'application/vnd.ms-excel', head: OLE },
  ppt: { type: 'application/vnd.ms-powerpoint', head: OLE }, hwp: { type: 'application/octet-stream', head: OLE },
  docx: { type: `${OOXML}wordprocessingml.document`, head: ZIP }, xlsx: { type: `${OOXML}spreadsheetml.sheet`, head: ZIP },
  pptx: { type: `${OOXML}presentationml.presentation`, head: ZIP }, hwpx: { type: 'application/octet-stream', head: ZIP },
  txt: { type: 'text/plain; charset=utf-8', head: TEXT }, csv: { type: 'text/csv; charset=utf-8', head: TEXT },
};
export const FILE_EXTENSIONS: readonly string[] = Object.keys(KINDS);
/** How many first bytes the content check reads. */
export const HEAD_BYTES = 512;
export const FILE_NAME_MAX = 200;

/** The lower-case extension of a name when it is allowed; otherwise undefined. */
export function extensionOf(name: string): string | undefined {
  const dot = name.lastIndexOf('.');
  if (dot <= 0 || dot === name.length - 1) return undefined;
  const ext = name.slice(dot + 1).toLowerCase();
  return Object.prototype.hasOwnProperty.call(KINDS, ext) ? ext : undefined;
}
export const contentTypeOf = (ext: string): string => KINDS[ext]?.type ?? 'application/octet-stream';
export const headMatches = (ext: string, head: Uint8Array): boolean => Object.prototype.hasOwnProperty.call(KINDS, ext) && KINDS[ext].head(head);

/** The name shown: the last path part, no control characters, NFC, trimmed, at most 200 characters keeping the extension. */
export function cleanFileName(name: string): string | undefined {
  const last = String(name ?? '').split(/[\\/]/).pop() ?? '';
  // eslint-disable-next-line no-control-regex
  const clean = last.replace(/[\u0000-\u001f\u007f]/g, '').normalize('NFC').trim();
  if (!clean || /^\.+$/.test(clean)) return undefined;
  const chars = [...clean];
  if (chars.length <= FILE_NAME_MAX) return clean;
  const dot = clean.lastIndexOf('.'), ext = dot > 0 ? [...clean.slice(dot)] : [];
  return chars.slice(0, FILE_NAME_MAX - ext.length).join('') + ext.join('');
}

const PART = /^[A-Za-z0-9_-]{1,40}$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** `<company>/<object>/<yyyy>/<mm>/<uuid>`, made by the server; the uploader's name is never part of it. */
export function storageKey(company: string, object: string, at: Date, uuid: string): string {
  if (!PART.test(company) || !PART.test(object) || !UUID.test(uuid)) throw new Error('STORAGE_KEY_INVALID');
  return `${company}/${object}/${at.getUTCFullYear()}/${String(at.getUTCMonth() + 1).padStart(2, '0')}/${uuid}`;
}
