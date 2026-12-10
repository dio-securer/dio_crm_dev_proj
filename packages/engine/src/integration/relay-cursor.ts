// F13b-2: the read position of a relay table. Rows are found by itrg_cdt, the time ERP wrote them (relay server local
// time, written by the query as 23 characters: CONVERT(varchar(23), dt, 126) padded with .000). A row may be committed
// later than its stamp says (a long ERP batch), so the position stays `lag` behind the relay clock; the periodic full
// pass catches what is still missed. Stamps of one form compare as text.

const STAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}$/;
export const isStamp = (s: string): boolean => STAMP.test(s) && !Number.isNaN(Date.parse(`${s}Z`));
const must = (s: string) => { if (!isStamp(s)) throw new Error(`not a relay stamp: ${s}`); return s; };

/** The stamp `ms` milliseconds earlier (clock arithmetic only; the relay's time zone does not matter). */
export function stampMinus(stamp: string, ms: number): string {
  return new Date(Date.parse(`${must(stamp)}Z`) - ms).toISOString().slice(0, 23);
}

/** max(previous, min(newest seen, relay now - lag)); null while nothing was ever seen. */
export function nextCursor(previous: string | null, newestSeen: string | null, relayNow: string, lagMs: number): string | null {
  if (previous !== null) must(previous);
  const limit = stampMinus(relayNow, lagMs);
  const candidate = newestSeen === null ? null : (must(newestSeen) < limit ? newestSeen : limit);
  if (candidate === null) return previous;
  return previous === null || candidate > previous ? candidate : previous;
}
