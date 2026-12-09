// F14-4: the folder driver of the file storage.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { FolderStorage, fileStorageFrom } from './file-storage';

const read = async (r: Readable) => { const parts: Buffer[] = []; for await (const c of r) parts.push(c as Buffer); return Buffer.concat(parts); };
const KEY = '01/account/2026/12/b3f1c2d4-0000-4000-8000-000000000001';

describe('FolderStorage', () => {
  let root: string;
  beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'f14-store-')); });
  afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

  it('writes, reads back the same bytes, and removes; no temp file is left', async () => {
    const s = new FolderStorage(root), bytes = Buffer.from([0, 1, 2, 255]);
    await s.put(KEY, Readable.from([bytes]));
    expect(await read(await s.open(KEY))).toEqual(bytes);
    expect(fs.readdirSync(path.join(root, '01/account/2026/12'))).toEqual(['b3f1c2d4-0000-4000-8000-000000000001']);
    await s.remove(KEY);
    await expect(s.open(KEY)).rejects.toThrow();
  });

  it('refuses keys that leave the root or are not storage keys, and does not keep a half-written file', async () => {
    const s = new FolderStorage(root);
    for (const key of ['../x', '/etc/passwd', '01/../../x', '01\\x', '']) await expect(s.put(key, Readable.from([Buffer.from('a')]))).rejects.toThrow();
    const broken = new Readable({ read() { this.destroy(new Error('cut')); } });
    await expect(s.put(KEY, broken)).rejects.toThrow('cut');
    expect(fs.existsSync(path.join(root, KEY))).toBe(false);
    expect(fs.readdirSync(path.join(root, '01/account/2026/12'))).toEqual([]);
  });

  it('is chosen by the settings; production needs an absolute folder', () => {
    expect(fileStorageFrom({ FILE_STORAGE_DRIVER: 'folder', FILE_STORAGE_ROOT: root, NODE_ENV: 'development' })).toBeInstanceOf(FolderStorage);
    expect(() => fileStorageFrom({ FILE_STORAGE_DRIVER: 'folder', FILE_STORAGE_ROOT: './storage', NODE_ENV: 'production' })).toThrow();
    expect(() => fileStorageFrom({ FILE_STORAGE_DRIVER: 'nope', FILE_STORAGE_ROOT: root, NODE_ENV: 'development' })).toThrow();
  });
});
