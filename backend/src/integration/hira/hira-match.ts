// REQ-7: is a HIRA clinic already an account or a lead? Pure: the caller reads the known places and passes them in.
//   1. the encrypted institution code is the same -> duplicate (CODE)
//   2. the name and the phone are the same -> duplicate (NAME_PHONE)
//   3. the name and the address are the same -> duplicate (NAME_ADDRESS)
//   4. only the address is the same (another clinic may share the building) -> new lead marked "check" (ADDRESS)
//   otherwise new.
import { HiraClinic, addressKey, nameKey, phoneKey } from './hira-clinic';

export interface KnownPlace { kind: 'account' | 'lead'; id: string; code: string | null; name: string | null; phone: string | null; address: string | null }
export type MatchBy = 'CODE' | 'NAME_PHONE' | 'NAME_ADDRESS' | 'ADDRESS';
export type ClinicMatch =
  | { outcome: 'DUPLICATE'; by: Exclude<MatchBy, 'ADDRESS'>; place: KnownPlace }
  | { outcome: 'CHECK'; by: 'ADDRESS'; place: KnownPlace }
  | { outcome: 'NEW' };

export interface PlaceIndex { byCode: Map<string, KnownPlace>; byNamePhone: Map<string, KnownPlace>; byNameAddress: Map<string, KnownPlace>; byAddress: Map<string, KnownPlace> }

const codeKey = (code: string | null | undefined) => (code ?? '').replace(/\s+/g, '');
/** Accounts first: when an account and a lead share a key, the account is the one named. */
export function placeIndex(places: readonly KnownPlace[]): PlaceIndex {
  const ix: PlaceIndex = { byCode: new Map(), byNamePhone: new Map(), byNameAddress: new Map(), byAddress: new Map() };
  for (const p of [...places.filter(x => x.kind === 'account'), ...places.filter(x => x.kind === 'lead')]) addPlace(ix, p);
  return ix;
}
/** Adds one place; a key already taken keeps its first place. */
export function addPlace(ix: PlaceIndex, p: KnownPlace): void {
  const put = (m: Map<string, KnownPlace>, key: string) => { if (key && !m.has(key)) m.set(key, p); };
  const n = nameKey(p.name), ph = phoneKey(p.phone), a = addressKey(p.address);
  put(ix.byCode, codeKey(p.code));
  if (n && ph) put(ix.byNamePhone, `${n}|${ph}`);
  if (n && a) put(ix.byNameAddress, `${n}|${a}`);
  put(ix.byAddress, a);
}

export function matchClinic(c: HiraClinic, ix: PlaceIndex): ClinicMatch {
  const byCode = ix.byCode.get(codeKey(c.code));
  if (byCode) return { outcome: 'DUPLICATE', by: 'CODE', place: byCode };
  const n = nameKey(c.name), ph = phoneKey(c.phone), a = addressKey(c.address);
  const byPhone = n && ph ? ix.byNamePhone.get(`${n}|${ph}`) : undefined;
  if (byPhone) return { outcome: 'DUPLICATE', by: 'NAME_PHONE', place: byPhone };
  const byNameAddress = n && a ? ix.byNameAddress.get(`${n}|${a}`) : undefined;
  if (byNameAddress) return { outcome: 'DUPLICATE', by: 'NAME_ADDRESS', place: byNameAddress };
  const byAddress = a ? ix.byAddress.get(a) : undefined;
  if (byAddress) return { outcome: 'CHECK', by: 'ADDRESS', place: byAddress };
  return { outcome: 'NEW' };
}
