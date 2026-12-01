// People's names for the approval and notification screens (F5-3/F5-4, docs/framework/design/F5-approval.md): read only,
// crm_user.user_name by public id, inside one company. Engine ids are public ids (GUIDs); an id that is not a GUID (a
// metadata org chart user) or that has no active row gets no name, and the screens show the id instead.
import { userKey } from '@dio-crm/engine';
import type { MetaQuery } from './crm-meta-version-store';

const GUID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;
/** At most this many ids per statement; a page of the approval box or notifications needs far fewer. */
const BATCH = 100;

export interface PeopleSource {
  /** The names of the ids that have one, keyed by userKey(id). */
  names(companyId: number, ids: readonly string[]): Promise<Map<string, string>>;
}

export class CrmPeople implements PeopleSource {
  constructor(private readonly db: { query: MetaQuery }) {}

  async names(companyId: number, ids: readonly string[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const wanted = [...new Set(ids.map(userKey))].filter(id => GUID.test(id));
    for (let i = 0; i < wanted.length; i += BATCH) {
      const part = wanted.slice(i, i + BATCH);
      const params: Record<string, unknown> = { company: companyId };
      part.forEach((id, n) => { params[`p${n}`] = id; });
      const list = part.map((_, n) => `@p${n}`).join(', ');
      const rows = (await this.db.query(`SELECT CONVERT(varchar(36), public_id) AS public_id, user_name FROM dbo.crm_user WHERE company_id = @company AND deleted_yn = 0 AND public_id IN (${list})`, params)).recordset;
      for (const r of rows) if (typeof r.user_name === 'string' && r.user_name.trim()) out.set(userKey(String(r.public_id)), r.user_name);
    }
    return out;
  }
}
