// Where attached files' bytes live (F14-4, docs/framework/design/F14-definition.md "저장소"). The server calls three things
// only; which driver answers is a setting, so a cloud storage (S3, per region) can take the folder's place later without
// changing any caller. Keys are made by the server (packages/engine files/rules.ts storageKey), never by the uploader.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export interface FileStorage {
  put(key: string, from: Readable): Promise<void>;
  open(key: string): Promise<Readable>;
  remove(key: string): Promise<void>;
}
export const FILE_STORAGE = Symbol('FILE_STORAGE');
const KEY = /^[A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+){1,6}$/;

/** One folder (a local disk, or a mounted on-premises share). Writes go to a temporary name, then are renamed. */
export class FolderStorage implements FileStorage {
  private readonly root: string;
  constructor(root: string) { this.root = path.resolve(root); }
  private where(key: string): string {
    if (!KEY.test(key)) throw new Error('STORAGE_KEY_INVALID');
    const full = path.resolve(this.root, key);
    if (!full.startsWith(this.root + path.sep)) throw new Error('STORAGE_KEY_INVALID');
    return full;
  }
  async put(key: string, from: Readable): Promise<void> {
    const full = this.where(key), temp = `${full}.${randomUUID()}.part`;
    await fs.promises.mkdir(path.dirname(full), { recursive: true });
    try {
      await pipeline(from, fs.createWriteStream(temp, { flags: 'wx' }));
      await fs.promises.rename(temp, full);
    } catch (error) {
      await fs.promises.rm(temp, { force: true });
      throw error;
    }
  }
  async open(key: string): Promise<Readable> {
    const full = this.where(key);
    await fs.promises.access(full, fs.constants.R_OK);
    return fs.createReadStream(full);
  }
  async remove(key: string): Promise<void> { await fs.promises.rm(this.where(key), { force: true }); }
}

export interface StorageSettings { FILE_STORAGE_DRIVER: string; FILE_STORAGE_ROOT: string; NODE_ENV: string }
export function fileStorageFrom(s: StorageSettings): FileStorage {
  if (s.FILE_STORAGE_DRIVER !== 'folder') throw new Error(`FILE_STORAGE_DRIVER_UNKNOWN: ${s.FILE_STORAGE_DRIVER}`);
  if (s.NODE_ENV === 'production' && !path.isAbsolute(s.FILE_STORAGE_ROOT)) throw new Error('FILE_STORAGE_ROOT must be an absolute path in production');
  return new FolderStorage(s.FILE_STORAGE_ROOT);
}
