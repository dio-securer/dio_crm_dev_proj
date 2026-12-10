// REQ-7: reading the HIRA hospital list (공공데이터포털, 건강보험심사평가원 병원정보서비스 getHospBasisList1, JSON with _type=json).
// Settings come from the environment only: CRM_HIRA_SERVICE_KEY (the portal's decoded key; never printed) and, optionally,
// CRM_HIRA_API_URL (the operation URL; the guide's address by default, the portal may move it to a newer version).
// Pages of 1,000 rows per dental class; a development key allows 1,000 calls a day, the whole country takes about 20.
import { HIRA_DENTAL_CLASSES } from './hira-clinic';

export const HIRA_DEFAULT_URL = 'https://apis.data.go.kr/B551182/hospInfoService1/getHospBasisList1';
export interface HiraApiSettings { serviceKey: string; url: string; pageSize: number }
export class HiraApiError extends Error { constructor(readonly code: string) { super(code); this.name = 'HiraApiError'; } }

export function hiraSettingsFrom(env: NodeJS.ProcessEnv): HiraApiSettings {
  const serviceKey = (env.CRM_HIRA_SERVICE_KEY ?? '').trim();
  if (!serviceKey) throw new HiraApiError('HIRA_SERVICE_KEY_MISSING');
  const url = (env.CRM_HIRA_API_URL ?? '').trim() || HIRA_DEFAULT_URL;
  if (!/^https:\/\/[^\s]+$/.test(url)) throw new HiraApiError('HIRA_API_URL_INVALID');
  return { serviceKey, url, pageSize: 1000 };
}

export interface HiraPage { items: Record<string, unknown>[]; totalCount: number }
type Fetch = (url: string) => Promise<{ ok: boolean; status: number; text(): Promise<string> }>;

/** One page out of the response text. The portal answers errors in XML even when JSON is asked; that is an error code. */
export function hiraPageOf(body: string): HiraPage {
  let doc: any; // eslint-disable-line @typescript-eslint/no-explicit-any
  try { doc = JSON.parse(body); } catch {
    const code = /<returnReasonCode>(\d+)<\/returnReasonCode>/.exec(body)?.[1] ?? /<resultCode>(\w+)<\/resultCode>/.exec(body)?.[1];
    throw new HiraApiError(code ? `HIRA_RESULT_${code}` : 'HIRA_NOT_JSON');
  }
  const header = doc?.response?.header, b = doc?.response?.body;
  const result = String(header?.resultCode ?? '');
  if (result !== '00' && result !== '0') throw new HiraApiError(`HIRA_RESULT_${result.replace(/\W/g, '') || 'NONE'}`);
  const raw = b?.items?.item;
  const items = raw === undefined || raw === null || raw === '' ? [] : Array.isArray(raw) ? raw : [raw];
  return { items, totalCount: Number(b?.totalCount ?? items.length) || 0 };
}

export function pageUrl(s: HiraApiSettings, classCode: string, pageNo: number): string {
  const q = new URLSearchParams({ serviceKey: s.serviceKey, pageNo: String(pageNo), numOfRows: String(s.pageSize), clCd: classCode, _type: 'json' });
  return `${s.url}?${q.toString()}`;
}

/** Every item of the dental classes, page by page. `onPage` sees each page as it comes. */
export async function readHiraDental(s: HiraApiSettings, onPage: (classCode: string, page: HiraPage) => void,
  get: Fetch = url => fetch(url)): Promise<Record<string, unknown>[]> {
  const all: Record<string, unknown>[] = [];
  for (const classCode of HIRA_DENTAL_CLASSES) {
    for (let pageNo = 1; pageNo <= 200; pageNo += 1) {
      const res = await get(pageUrl(s, classCode, pageNo));
      if (!res.ok) throw new HiraApiError(`HIRA_HTTP_${res.status}`);
      const page = hiraPageOf(await res.text());
      onPage(classCode, page);
      all.push(...page.items);
      if (!page.items.length || pageNo * s.pageSize >= page.totalCount) break;
    }
  }
  return all;
}
