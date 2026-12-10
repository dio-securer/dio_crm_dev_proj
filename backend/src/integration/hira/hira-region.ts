// REQ-7: the lead's province and district choices (codes region_sido / region_sigungu, administrative codes) for a HIRA
// clinic. HIRA sends its own codes and short names ("서울", "중랑구", "수원장안구"), so the match is by name: the province by
// its short form, the district by its name without spaces, or without the city part's "시" ("수원시 장안구" -> "수원장안구").
// A province with one district (세종) takes it. No match leaves both empty; the HIRA district code is kept on the lead anyway.

export interface RegionCode { code: string; label: string; parent?: string }
export interface RegionCodes { sido: readonly RegionCode[]; sigungu: readonly RegionCode[] }

/** "서울특별시" -> "서울", "충청북도" -> "충북", "강원특별자치도" -> "강원", "세종시" -> "세종". */
export function sidoShort(name: string): string {
  const s = name.replace(/\s+/g, '');
  const pair = /^(.)(청|라|상)(.)도$/.exec(s);
  return pair ? `${pair[1]}${pair[3]}` : s.slice(0, 2);
}
const squash = (s: string) => s.replace(/\s+/g, '');
const withoutCity = (s: string) => s.replace(/^(\S+?)시\s*(\S+[구])$/, '$1$2').replace(/\s+/g, '');

export function regionOf(sidoName: string | null, districtName: string | null, codes: RegionCodes): { sido: string | null; sigungu: string | null } {
  if (!sidoName) return { sido: null, sigungu: null };
  const sido = codes.sido.find(c => sidoShort(c.label) === sidoShort(sidoName));
  if (!sido) return { sido: null, sigungu: null };
  const inSido = codes.sigungu.filter(c => c.parent === sido.code);
  if (inSido.length === 1) return { sido: sido.code, sigungu: inSido[0].code };
  if (!districtName) return { sido: sido.code, sigungu: null };
  const want = squash(districtName);
  const hit = inSido.find(c => squash(c.label) === want) ?? inSido.find(c => withoutCity(c.label) === want);
  return { sido: sido.code, sigungu: hit ? hit.code : null };
}
