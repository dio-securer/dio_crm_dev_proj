// The page of a list (limit, offset) as the query gives it; moved out of engine-records.ts (size, G03).
import type { Page } from '../../database/crm-obj-sql';
import { EngineApiError } from './engine-records';

const COUNT = /^[0-9]{1,7}$/;
export const PAGE_MAX = 200;
export const PAGE_DEFAULT = 50;

export function pageOf(query: { limit?: unknown; offset?: unknown }, defaultLimit = PAGE_DEFAULT): Page {
  const num = (v: unknown, fallback: number) => {
    if (v === undefined) return fallback;
    if (typeof v !== 'string' || !COUNT.test(v)) throw new EngineApiError(400, 'BAD_PAGE');
    return Number(v);
  };
  const limit = num(query.limit, defaultLimit), offset = num(query.offset, 0);
  if (limit < 1 || limit > PAGE_MAX) throw new EngineApiError(400, 'BAD_PAGE');
  return { limit, offset };
}
