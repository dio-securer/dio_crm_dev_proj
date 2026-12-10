// REQ-7: one dental clinic of the HIRA hospital list (건강보험심사평가원 병원정보서비스 getHospBasisList1, guide 2021-06-16),
// read from a response item, and the normal forms the duplicate check compares (name, phone, address). Pure: no IO.
// Korean words live here and not in the engine: they are data of this Korean source, not screen text (G04 covers the engine).

/** The dental classes of the list: 41 dental hospital, 51 dental clinic (clCd). */
export const HIRA_DENTAL_CLASSES = ['41', '51'] as const;
/** The lead's hospital type (code group account_hira_account_type) for a HIRA class. */
export const HOSPITAL_TYPE_OF_CLASS: Readonly<Record<string, string>> = { '51': 'V01', '41': 'V02' };

export interface HiraClinic {
  /** ykiho, the encrypted institution code (암호화요양기호): the first duplicate key. */
  code: string;
  name: string;
  classCode: string;
  address: string | null;
  zip: string | null;
  phone: string | null;
  /** estbDd as YYYY-MM-DD. */
  openDate: string | null;
  sidoCode: string | null;
  sidoName: string | null;
  /** HIRA's own district code (sgguCd), not the administrative code: the key of the ERP area owner table. */
  districtCode: string | null;
  districtName: string | null;
  dong: string | null;
  x: number | null;
  y: number | null;
  doctors: number | null;
  specialists: number | null;
  website: string | null;
}

type Item = Record<string, unknown>;
const text = (v: unknown): string | null => {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/\s+/g, ' ').trim();
  return s ? s : null;
};
const num = (v: unknown): number | null => {
  const s = text(v);
  if (s === null) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
};
const pick = (item: Item, name: string): unknown => {
  if (name in item) return item[name];
  const lower = name.toLowerCase();
  const found = Object.keys(item).find(k => k.toLowerCase() === lower);
  return found === undefined ? undefined : item[found];
};
const dateOf = (v: unknown): string | null => {
  const s = text(v);
  if (!s || !/^\d{8}$/.test(s)) return null;
  const iso = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
  return Number.isFinite(Date.parse(iso)) && new Date(iso).toISOString().slice(0, 10) === iso ? iso : null;
};
const urlOf = (v: unknown): string | null => {
  const s = text(v);
  return s && /^https?:\/\/\S+$/i.test(s) ? s : null;
};

/** A clinic from one response item; null when the item has no code or no name. The code loses all its white space. */
export function hiraClinicOf(item: Item): HiraClinic | null {
  const code = text(pick(item, 'ykiho'))?.replace(/\s+/g, '') ?? null;
  const name = text(pick(item, 'yadmNm'));
  if (!code || !name) return null;
  const zip = text(pick(item, 'postNo'));
  return {
    code, name, classCode: text(pick(item, 'clCd')) ?? '',
    address: text(pick(item, 'addr')), zip: zip && /^\d{5}$/.test(zip) ? zip : null, phone: text(pick(item, 'telno')),
    openDate: dateOf(pick(item, 'estbDd')),
    sidoCode: text(pick(item, 'sidoCd')), sidoName: text(pick(item, 'sidoCdNm')),
    districtCode: text(pick(item, 'sgguCd')), districtName: text(pick(item, 'sgguCdNm')), dong: text(pick(item, 'emdongNm')),
    x: num(pick(item, 'XPos')), y: num(pick(item, 'YPos')),
    doctors: num(pick(item, 'drTotCnt')), specialists: num(pick(item, 'detySdrCnt')), website: urlOf(pick(item, 'hospUrl')),
  };
}

const NAME_HEAD = /^(의료법인|재단법인|사단법인|\(의\)|\(재\)|\(사\)|\(주\)|주식회사)/;
const NAME_TAIL = /(치과의원|치과병원|치과)$/;
/** The name compared: no spaces, brackets or punctuation, no legal-form prefix, no dental suffix, lower case. */
export function nameKey(name: string | null | undefined): string {
  if (!name) return '';
  let s = name.replace(/\s+/g, '');
  for (let i = 0; i < 3 && NAME_HEAD.test(s); i += 1) s = s.replace(NAME_HEAD, '');
  s = s.replace(/[()[\]{}.,·\-_'"]/g, '').replace(NAME_TAIL, '');
  return s.toLowerCase();
}
/** The phone compared: digits only; fewer than 7 digits is no phone. */
export function phoneKey(phone: string | null | undefined): string {
  const d = (phone ?? '').replace(/\D/g, '');
  return d.length >= 7 ? d : '';
}
/**
 * The address compared: the road and building number (or lot) without the province, the brackets, the floor and spaces.
 * "서울특별시 중랑구 신내로 156 (신내동)" and "서울 중랑구 신내로 156, 2층" give the same key.
 */
export function addressKey(address: string | null | undefined): string {
  if (!address) return '';
  const s = address.replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
  const words = s.split(' ');
  const rest = words.length > 1 && /(시|도)$|^(서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)$/.test(words[0]) ? words.slice(1) : words;
  const joined = rest.join(' ');
  const road = /^(.*?(?:로|길)\s*\d+(?:-\d+)?)/.exec(joined) ?? /^(.*?\d+(?:-\d+)?)(?:\s|,|$)/.exec(joined);
  return (road ? road[1] : joined).replace(/[\s,]/g, '');
}
