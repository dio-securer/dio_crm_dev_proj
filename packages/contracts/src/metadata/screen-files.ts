// Screen files (F10-5, docs/framework/design/F10-lead.md §6): one screen is objects/<object>/screens/<screen>.json, or, when
// that would pass the file limits, objects/<object>/screens/<screen>/01.json, 02.json, ... Every chunk is a whole screen entry
// of the same screen; read back, the chunks join in number order (tabs, sections, field placements, extension fields).
// The writer puts the tabs and sections in the first chunk and the field placements after them, so a chunk is never empty.
import { MAX_FILE_BYTES, MAX_FILE_LINES, byteCount, canonicalJson, lineCount } from './canonical';
import { ROOT, chunkName } from './layout';
import type { ScreenEntry } from './schemas';

/** Budget of one chunk, below the limits like the field chunks, so a chunk never needs a guard baseline entry. */
const CHUNK_LINES = MAX_FILE_LINES - 20, CHUNK_BYTES = MAX_FILE_BYTES - 1000;

export const screenFilePath = (objectKey: string, screenKey: string) => `${ROOT}objects/${objectKey}/screens/${screenKey}.json`;
export const screenChunkPrefix = (objectKey: string, screenKey: string) => `${ROOT}objects/${objectKey}/screens/${screenKey}/`;
/** True for the screen's single file and for each of its chunk files. */
export const isScreenFile = (path: string, objectKey: string, screenKey: string) =>
  path === screenFilePath(objectKey, screenKey) || (path.startsWith(screenChunkPrefix(objectKey, screenKey)) && /^\d{2}\.json$/.test(path.slice(screenChunkPrefix(objectKey, screenKey).length)));

/** The chunks of one screen joined (in the order given). */
export function joinScreenChunks(chunks: readonly ScreenEntry[]): ScreenEntry {
  const [first] = chunks;
  return {
    screen: { ...first.screen, tabs: chunks.flatMap(c => c.screen.tabs), sections: chunks.flatMap(c => c.screen.sections) },
    fields: { ...first.fields, fields: chunks.flatMap(c => c.fields.fields), extensionDefinitions: chunks.flatMap(c => c.fields.extensionDefinitions) },
  };
}

const fits = (text: string, lines: number, bytes: number) => lineCount(text) <= lines && byteCount(text) <= bytes;

/** The files of one screen: the single file when it fits the limits, otherwise chunks within the chunk budget. */
export function screenEntryFiles(objectKey: string, entry: ScreenEntry): { path: string; content: string }[] {
  const whole = canonicalJson(entry);
  if (fits(whole, MAX_FILE_LINES, MAX_FILE_BYTES)) return [{ path: screenFilePath(objectKey, entry.screen.screenKey), content: whole }];
  const prefix = screenChunkPrefix(objectKey, entry.screen.screenKey);
  const empty = (head: boolean): ScreenEntry => ({
    screen: { ...entry.screen, tabs: head ? entry.screen.tabs : [], sections: head ? entry.screen.sections : [] },
    fields: { ...entry.fields, fields: [], extensionDefinitions: head ? entry.fields.extensionDefinitions : [] },
  });
  const out: { path: string; content: string }[] = [];
  let current = empty(true);
  const flush = () => { out.push({ path: `${prefix}${chunkName(out.length + 1)}`, content: canonicalJson(current) }); current = empty(false); };
  for (const f of entry.fields.fields) {
    const next = { ...current, fields: { ...current.fields, fields: [...current.fields.fields, f] } };
    if (current.fields.fields.length && !fits(canonicalJson(next), CHUNK_LINES, CHUNK_BYTES)) { flush(); current = { ...current, fields: { ...current.fields, fields: [f] } }; }
    else current = next;
  }
  flush();
  return out;
}
