import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { applyEnvFile, findServerEnvFile, parseEnvText } from './server-env-file';

describe('backend/.env at server start', () => {
  it('reads KEY=value lines: comments, export, quotes and Windows line ends', () => {
    const text = '﻿# comment\r\nCRM_DB_SERVER=localhost\r\nexport CRM_DB_PORT = 5432\r\nCRM_DB_PASSWORD="p#w=1"\r\n\r\nnot a line\r\n';
    expect(parseEnvText(text)).toEqual({ CRM_DB_SERVER: 'localhost', CRM_DB_PORT: '5432', CRM_DB_PASSWORD: 'p#w=1' });
  });

  it('fills only unset or blank variables; a set variable wins', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'env-file-'));
    const file = path.join(dir, '.env');
    fs.writeFileSync(file, 'CRM_DB_SERVER=from-file\nCRM_DB_USER=crm_app\nCRM_DB_DATABASE=dio_crm\n');
    const env: NodeJS.ProcessEnv = { CRM_DB_SERVER: 'from-window', CRM_DB_DATABASE: '  ' };
    expect(applyEnvFile(env, file)).toEqual(['CRM_DB_USER', 'CRM_DB_DATABASE']);
    expect(env).toEqual({ CRM_DB_SERVER: 'from-window', CRM_DB_USER: 'crm_app', CRM_DB_DATABASE: 'dio_crm' });
  });

  it('a missing file changes nothing', () => {
    const env: NodeJS.ProcessEnv = { A: '1' };
    expect(applyEnvFile(env, path.join(os.tmpdir(), 'no-such-dir-xyz', '.env'))).toEqual([]);
    expect(applyEnvFile(env, undefined)).toEqual([]);
    expect(env).toEqual({ A: '1' });
  });

  it('finds backend/.env from src/config and from dist/src/config', () => {
    const backend = path.resolve(__dirname, '../..');
    expect(findServerEnvFile(__dirname)).toBe(path.join(backend, '.env'));
    expect(findServerEnvFile(path.join(backend, 'dist', 'src', 'config'))).toBe(path.join(backend, '.env'));
  });
});
