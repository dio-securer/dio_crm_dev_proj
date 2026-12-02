// Reads the repository's metadata/ folder as { path, content } pairs (the engine itself does no IO).
const fs = require('node:fs');
const path = require('node:path');

const repo = path.resolve(__dirname, '../../..');
function readMetadata() {
  const out = [];
  const walk = dir => {
    for (const e of fs.readdirSync(path.join(repo, dir), { withFileTypes: true })) {
      const rel = `${dir}/${e.name}`;
      if (e.isDirectory()) walk(rel); else out.push({ path: rel, content: fs.readFileSync(path.join(repo, rel), 'utf8') });
    }
  };
  walk('metadata');
  return out;
}
/**
 * The metadata files with the JSON file at `file` changed by `edit`. When the repository keeps that file in chunks
 * (`fields/NN.json`, `screens/<screen>/NN.json`), the chunks are joined for the edit and split again after it, so a test
 * names `objects/<object>/fields.json` or `screens/<screen>.json` whatever the split.
 */
function editJson(files, file, edit) {
  if (files.some(f => f.path === file)) return files.map(f => {
    if (f.path !== file) return f;
    const doc = JSON.parse(f.content);
    edit(doc);
    return { ...f, content: JSON.stringify(doc) };
  });
  const prefix = file.replace(/\.json$/, '/'), chunks = files.filter(f => f.path.startsWith(prefix) && /^\d{2}\.json$/.test(f.path.slice(prefix.length)));
  if (!chunks.length) return files;
  chunks.sort((a, b) => a.path.localeCompare(b.path));
  const docs = chunks.map(c => JSON.parse(c.content)), others = files.filter(f => !chunks.includes(f));
  const { joinScreenChunks, screenEntryFiles } = require('@dio-crm/contracts/metadata');
  if (file.endsWith('/fields.json')) {
    const doc = { fields: docs.flatMap(d => d.fields) };
    edit(doc);
    const home = new Map(docs.flatMap((d, i) => d.fields.map(x => [x.key, i])));
    const parts = docs.map(() => []);
    for (const x of doc.fields) parts[home.get(x.key) ?? parts.length - 1].push(x);
    return [...others, ...chunks.map((c, i) => ({ ...c, content: JSON.stringify({ fields: parts[i] }) }))];
  }
  const entry = joinScreenChunks(docs);
  edit(entry);
  const objectKey = file.split('/')[2];
  return [...others, ...screenEntryFiles(objectKey, entry)];
}
/** The JSON document at `file`, joined from its chunks when the repository keeps it in chunks (as editJson). */
function readJson(files, file) {
  let doc;
  editJson(files, file, d => { doc = JSON.parse(JSON.stringify(d)); });
  return doc;
}
module.exports = { readMetadata, editJson, readJson };
