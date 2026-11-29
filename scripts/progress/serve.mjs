#!/usr/bin/env node
// Progress dashboard: `node scripts/progress/serve.mjs` then open http://127.0.0.1:3211
// Options: --port <n> (default 3211), --fetch-every <seconds> (default 120, 0 = never run `git fetch`),
//          --once <file> (write a one-off HTML snapshot and exit).
// Listens on 127.0.0.1 only. It reads the repository; the only thing it runs that talks to the network is `git fetch`.
import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { collectStatus } from './collect.mjs';
import { fetchOrigin } from './git.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '..', '..');

function option(name, fallback) {
  const index = process.argv.indexOf(name);
  return index >= 0 && process.argv[index + 1] !== undefined ? process.argv[index + 1] : fallback;
}

const port = Number(option('--port', process.env.PROGRESS_PORT || 3211));
const fetchEvery = Number(option('--fetch-every', 120));
const once = option('--once', null);

let fetchState = null;
let fetching = false;

async function refreshRemote() {
  if (fetching) return;
  fetching = true;
  try {
    fetchState = await fetchOrigin(root);
  } finally {
    fetching = false;
  }
}

async function page() {
  return readFile(join(here, 'page.html'), 'utf8');
}

if (once) {
  if (fetchEvery > 0) await refreshRemote();
  const status = await collectStatus(root, { fetchState });
  const embedded = JSON.stringify(status).replace(/</g, '\\u003c');
  const html = (await page()).replace('/*SNAPSHOT*/null', embedded);
  await writeFile(resolve(once), html, 'utf8');
  console.log(`snapshot written: ${resolve(once)}`);
  process.exit(0);
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  try {
    if (url.pathname === '/' || url.pathname === '/index.html') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(await page());
      return;
    }
    if (url.pathname === '/api/status') {
      if (url.searchParams.get('fetch') === '1') await refreshRemote();
      const status = await collectStatus(root, { fetchState });
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
      res.end(JSON.stringify(status));
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('not found');
  } catch (error) {
    res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
    res.end(String(error && error.stack ? error.stack : error));
  }
});

server.listen(port, '127.0.0.1', () => {
  console.log(`progress dashboard: http://127.0.0.1:${port}  (repo: ${root})`);
  if (fetchEvery > 0) {
    refreshRemote();
    setInterval(refreshRemote, fetchEvery * 1000).unref();
  }
});
