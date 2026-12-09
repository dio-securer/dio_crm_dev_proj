// The login carries no company and login_id is unique only per company (F3-1 adds synthetic users of company -1):
// the lookup must prefer a real company's user (id >= 0) over a synthetic one with the same login, deterministically.
import { UnauthorizedException } from '@nestjs/common';
import { AuthService } from './auth.service';

const sqlite = (process as any).getBuiltinModule('node:sqlite');

function users(rows: { user_id: number; company_id: number; login_id: string; is_active?: number }[]) {
  const db = new sqlite.DatabaseSync(':memory:');
  db.exec(`CREATE TABLE crm_user (user_id INTEGER, public_id TEXT, login_id TEXT, user_name TEXT, company_id INTEGER, organization_id INTEGER,
    password_hash TEXT, is_active INTEGER, deleted_yn INTEGER)`);
  db.exec(`CREATE TABLE crm_company (company_id INTEGER, company_code TEXT)`);
  db.exec(`INSERT INTO crm_company VALUES (1, 'DIO'), (-1, 'TEST1')`);
  for (const r of rows) db.prepare('INSERT INTO crm_user VALUES (?, ?, ?, ?, ?, NULL, ?, ?, 0)').run(r.user_id, `P${r.user_id}`, r.login_id, 'n', r.company_id, '!no', r.is_active ?? 1);
  const seen: string[] = [];
  const query = async (text: string, params: Record<string, unknown>) => {
    seen.push(text);
    // SQL Server -> SQLite: TOP 1 becomes LIMIT 1, CONVERT of the uniqueidentifier is the text itself.
    const sql = text.replace('SELECT TOP 1', 'SELECT').replace('CONVERT(varchar(36), u.public_id)', 'u.public_id').replace(/@(\w+)/g, ':$1') + ' LIMIT 1';
    return { recordset: db.prepare(sql).all(params) };
  };
  return { svc: new AuthService({ query } as any, {} as any), seen };
}
const find = (svc: AuthService, login: string) => (svc as any).findUserByLogin(login) as Promise<{ user_id: number } | undefined>;

describe('login lookup order', () => {
  it('F13-1: the found user carries the company code (crm_company.company_code)', async () => {
    const { svc } = users([{ user_id: 3, company_id: 1, login_id: 'kim' }]);
    expect(await find(svc, 'kim')).toMatchObject({ user_id: 3, company_code: 'DIO' });
  });

  it('prefers a real company over a synthetic one, whatever the insert order', async () => {
    const a = users([{ user_id: 1, company_id: -1, login_id: 'v-dom-head' }, { user_id: 2, company_id: 5, login_id: 'v-dom-head' }]);
    expect((await find(a.svc, 'v-dom-head'))?.user_id).toBe(2);
    const b = users([{ user_id: 7, company_id: 5, login_id: 'x' }, { user_id: 3, company_id: -1, login_id: 'x' }]);
    expect((await find(b.svc, 'x'))?.user_id).toBe(7);
    expect(a.seen[0]).toMatch(/ORDER BY CASE WHEN u.company_id < 0 THEN 1 ELSE 0 END, u.user_id/);
  });
  it('among real companies takes the oldest user; a synthetic-only login is still found but cannot pass the password', async () => {
    const c = users([{ user_id: 9, company_id: 2, login_id: 'x' }, { user_id: 4, company_id: 3, login_id: 'x' }, { user_id: 1, company_id: -1, login_id: 'x' }]);
    expect((await find(c.svc, 'x'))?.user_id).toBe(4);
    const d = users([{ user_id: 1, company_id: -1, login_id: 'v-only' }]);
    expect((await find(d.svc, 'v-only'))?.user_id).toBe(1);
    await expect(d.svc.login('v-only', 'anything')).rejects.toBeInstanceOf(UnauthorizedException);
  });
  it('skips inactive users', async () => {
    const e = users([{ user_id: 2, company_id: 5, login_id: 'x', is_active: 0 }, { user_id: 1, company_id: -1, login_id: 'x' }]);
    expect((await find(e.svc, 'x'))?.user_id).toBe(1);
  });
});
