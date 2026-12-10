// REQ-7: the pure parts of the HIRA prospects run: reading a response item, the compared forms, the duplicate check, the
// owner from the ERP area owner rows, the province and district choices, and the API page. SYNTHETIC values only.
import { addressKey, hiraClinicOf, nameKey, phoneKey } from './hira-clinic';
import { matchClinic, placeIndex } from './hira-match';
import { areaOwnerRowOf, assignOwner, koreanDay, rowsInForce } from './hira-assign';
import { regionOf, sidoShort } from './hira-region';
import { HiraApiError, hiraPageOf, hiraSettingsFrom, pageUrl, readHiraDental } from './hira-api';

const ITEM = { addr: '서울특별시 중랑구 신내로 156 (신내동)', clCd: '51', estbDd: '20110309', postNo: '02053', sgguCd: '110019', sgguCdNm: '중랑구',
  sidoCd: '110000', sidoCdNm: '서울', telno: '02-2276-7000', XPos: '127.09854004628151', YPos: '37.6132113197367', yadmNm: '시험치과의원',
  ykiho: ' JDQ4MTg4MSM1\n MSMkMSMk ', drTotCnt: '3', detySdrCnt: '1', hospUrl: 'http://example.test', emdongNm: '신내동' };

describe('HIRA clinic', () => {
  it('reads an item: the code loses its white space, the date and numbers are typed, a bad zip or url is dropped', () => {
    const c = hiraClinicOf(ITEM)!;
    expect(c).toMatchObject({ code: 'JDQ4MTg4MSM1MSMkMSMk', name: '시험치과의원', classCode: '51', openDate: '2011-03-09', zip: '02053', districtCode: '110019',
      doctors: 3, specialists: 1, x: 127.09854004628151, website: 'http://example.test' });
    expect(hiraClinicOf({ ...ITEM, postNo: '0205', hospUrl: 'www.x', estbDd: '20111340' })).toMatchObject({ zip: null, website: null, openDate: null });
    expect(hiraClinicOf({ ...ITEM, ykiho: ' ' })).toBeNull();
    expect(hiraClinicOf({ ...ITEM, yadmNm: '' })).toBeNull();
  });
  it('compares names without legal form, dental suffix and spaces; phones by digits; addresses by road and number', () => {
    expect(nameKey('의료법인 시험 치과의원')).toBe(nameKey('시험치과'));
    expect(nameKey('(주)시험치과병원')).toBe('시험');
    expect(phoneKey('02-2276-7000')).toBe('0222767000');
    expect(phoneKey('02-12')).toBe('');
    expect(addressKey('서울특별시 중랑구 신내로 156 (신내동)')).toBe(addressKey('서울 중랑구 신내로 156, 2층'));
    expect(addressKey('서울특별시 중랑구 신내로 156')).not.toBe(addressKey('서울특별시 중랑구 신내로 158'));
  });
});

describe('duplicate check', () => {
  const ix = placeIndex([
    { kind: 'lead', id: 'L1', code: 'K1', name: 'X', phone: null, address: null },
    { kind: 'account', id: 'A1', code: 'K1', name: '바른치과', phone: '02-1', address: null },
    { kind: 'account', id: 'A2', code: null, name: '밝은치과의원', phone: '02-555-1234', address: null },
    { kind: 'lead', id: 'L2', code: null, name: '푸른치과', phone: null, address: '서울 중랑구 망우로 30' },
    { kind: 'account', id: 'A3', code: null, name: '다른치과', phone: null, address: '서울 중랑구 망우로 40' },
  ]);
  const clinic = (more: Record<string, unknown>) => hiraClinicOf({ ...ITEM, ...more })!;
  it('the code first, an account before a lead', () => {
    expect(matchClinic(clinic({ ykiho: 'K1' }), ix)).toMatchObject({ outcome: 'DUPLICATE', by: 'CODE', place: { id: 'A1' } });
  });
  it('then name and phone, then name and address; the address alone asks for a check', () => {
    expect(matchClinic(clinic({ ykiho: 'N1', yadmNm: '밝은 치과', telno: '025551234' }), ix)).toMatchObject({ outcome: 'DUPLICATE', by: 'NAME_PHONE', place: { id: 'A2' } });
    expect(matchClinic(clinic({ ykiho: 'N2', yadmNm: '푸른치과의원', addr: '서울특별시 중랑구 망우로 30 (상봉동)' }), ix)).toMatchObject({ outcome: 'DUPLICATE', by: 'NAME_ADDRESS' });
    expect(matchClinic(clinic({ ykiho: 'N3', yadmNm: '새치과', addr: '서울특별시 중랑구 망우로 40, 3층' }), ix)).toMatchObject({ outcome: 'CHECK', by: 'ADDRESS', place: { id: 'A3' } });
    expect(matchClinic(clinic({ ykiho: 'N4', yadmNm: '새치과', addr: '서울특별시 중랑구 망우로 50' }), ix)).toEqual({ outcome: 'NEW' });
  });
});

describe('owner from the ERP area owner rows', () => {
  const row = (emp: string, more: Record<string, string | null> = {}) => ({ co_cd: '01', sggu_cd: '110019', emp_no: emp, main_yn: 'N', fr_dt: '20260101', to_dt: null, ...more });
  const users = new Map([['E1', 'U1'], ['E2', 'U2'], ['E3', 'U3']]);
  const inForce = (rows: Record<string, string | null>[], flag: string | null = null) => rowsInForce(rows.map(r => areaOwnerRowOf(r, flag, false)!), '01', '20261210');
  it('the main owner; else the one holding the fewest leads, ties by employee number', () => {
    expect(assignOwner('110019', inForce([row('E2'), row('E1', { main_yn: 'Y' })]), users, new Map([['U1', 9]]))).toEqual({ kind: 'OWNER', owner: 'U1', empNo: 'E1' });
    expect(assignOwner('110019', inForce([row('E3'), row('E2')]), users, new Map())).toMatchObject({ owner: 'U2' });
    expect(assignOwner('110019', inForce([row('E3'), row('E2')]), users, new Map([['U2', 1]]))).toMatchObject({ owner: 'U3' });
  });
  it('rows out of their dates, of another ERP company or deleted do not count; no user is unassigned', () => {
    expect(inForce([row('E1', { to_dt: '2026-12-09' }), row('E2', { fr_dt: '20261211' }), row('E3', { co_cd: '02' })])).toEqual([]);
    expect(inForce([row('E1')], 'D')).toEqual([]);
    expect(assignOwner('110019', inForce([row('E9')]), users, new Map())).toEqual({ kind: 'UNASSIGNED', reason: 'NO_CRM_USER' });
    expect(assignOwner('999999', inForce([row('E1')]), users, new Map())).toEqual({ kind: 'UNASSIGNED', reason: 'NO_AREA_OWNER' });
    expect(assignOwner(null, inForce([row('E1')]), users, new Map())).toEqual({ kind: 'UNASSIGNED', reason: 'NO_AREA_OWNER' });
    expect(areaOwnerRowOf({ co_cd: '01', sggu_cd: null, emp_no: 'E1' }, null, false)).toBeNull();
  });
  it('today in Korean time', () => {
    expect(koreanDay(new Date('2026-12-09T15:30:00Z'))).toBe('20261210');
  });
});

describe('province and district choices', () => {
  const codes = { sido: [{ code: '11', label: '서울특별시' }, { code: '41', label: '경기도' }, { code: '43', label: '충청북도' }, { code: '36', label: '세종특별자치시' }],
    sigungu: [{ code: '11260', label: '중랑구', parent: '11' }, { code: '11110', label: '종로구', parent: '11' }, { code: '41111', label: '수원시 장안구', parent: '41' },
      { code: '41113', label: '수원시 권선구', parent: '41' }, { code: '36110', label: '세종특별자치시', parent: '36' }] };
  it('matches by short names and district names', () => {
    expect([sidoShort('충청북도'), sidoShort('서울특별시'), sidoShort('세종시')]).toEqual(['충북', '서울', '세종']);
    expect(regionOf('서울', '중랑구', codes)).toEqual({ sido: '11', sigungu: '11260' });
    expect(regionOf('경기', '수원장안구', codes)).toEqual({ sido: '41', sigungu: '41111' });
    expect(regionOf('세종시', '세종시', codes)).toEqual({ sido: '36', sigungu: '36110' });
    expect(regionOf('경기', '없는구', codes)).toEqual({ sido: '41', sigungu: null });
    expect(regionOf('없음', '중랑구', codes)).toEqual({ sido: null, sigungu: null });
  });
});

describe('HIRA API', () => {
  const settings = { serviceKey: 'k+/=', url: 'https://example.test/op', pageSize: 2 };
  it('settings need the key; the URL must be https', () => {
    expect(() => hiraSettingsFrom({})).toThrow('HIRA_SERVICE_KEY_MISSING');
    expect(() => hiraSettingsFrom({ CRM_HIRA_SERVICE_KEY: 'k', CRM_HIRA_API_URL: 'http://x' })).toThrow('HIRA_API_URL_INVALID');
    expect(hiraSettingsFrom({ CRM_HIRA_SERVICE_KEY: 'k' }).url).toMatch(/^https:\/\/apis\.data\.go\.kr\//);
    expect(pageUrl(settings, '51', 3)).toBe('https://example.test/op?serviceKey=k%2B%2F%3D&pageNo=3&numOfRows=2&clCd=51&_type=json');
  });
  it('a page: one item or many; an error code, also when the portal answers in XML', () => {
    const page = (item: unknown, code = '00') => JSON.stringify({ response: { header: { resultCode: code }, body: { items: { item }, totalCount: 3 } } });
    expect(hiraPageOf(page({ ykiho: 'a' }))).toEqual({ items: [{ ykiho: 'a' }], totalCount: 3 });
    expect(hiraPageOf(page([{ ykiho: 'a' }, { ykiho: 'b' }])).items).toHaveLength(2);
    expect(hiraPageOf(JSON.stringify({ response: { header: { resultCode: '00' }, body: { items: '', totalCount: 0 } } })).items).toEqual([]);
    expect(() => hiraPageOf(page([], '22'))).toThrow('HIRA_RESULT_22');
    expect(() => hiraPageOf('<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>')).toThrow(HiraApiError);
  });
  it('reads every page of both dental classes', async () => {
    const asked: string[] = [];
    const get = async (url: string) => {
      asked.push(url);
      const n = Number(/pageNo=(\d+)/.exec(url)![1]), cl = /clCd=(\d+)/.exec(url)![1];
      const items = cl === '51' ? (n === 1 ? [{ ykiho: 'a' }, { ykiho: 'b' }] : [{ ykiho: 'c' }]) : [{ ykiho: 'h' }];
      return { ok: true, status: 200, text: async () => JSON.stringify({ response: { header: { resultCode: '00' }, body: { items: { item: items }, totalCount: cl === '51' ? 3 : 1 } } }) };
    };
    const all = await readHiraDental(settings, () => undefined, get);
    expect(all.map(i => i.ykiho)).toEqual(['h', 'a', 'b', 'c']);
    expect(asked).toHaveLength(3);
    await expect(readHiraDental(settings, () => undefined, async () => ({ ok: false, status: 503, text: async () => '' }))).rejects.toThrow('HIRA_HTTP_503');
  });
});
