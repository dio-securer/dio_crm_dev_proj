// F13a-1: named parameters to positional ones, and the same statements really run on PostgreSQL (PGlite).
import { pgliteDb } from '../../test/support/pglite-db';
import type { TestDb } from '../../test/support/pglite-db';
import { paramValue, toPositional } from './pg-sql';
import { dateParam, dateTimeParam } from './sql-params';

describe('pg-sql: named parameters', () => {
  it('numbers each name once, in order of first use; unused parameters are not sent', () => {
    expect(toPositional('SELECT * FROM t WHERE a=@a AND b=@b OR a=@a', { b: 2, a: 1, c: 3 })).toEqual({ text: 'SELECT * FROM t WHERE a=$1 AND b=$2 OR a=$1', values: [1, 2] });
  });
  it('leaves quotes, comments, dollar text and casts alone', () => {
    const sql = "SELECT '@a', \"@b\", 'it''s @c' -- @d\n, /* @e */ $x$ @f $x$, @g::text, email FROM t WHERE mail LIKE '%@%'";
    expect(toPositional(sql, { g: 'v' })).toEqual({ text: sql.replace('@g', '$1'), values: ['v'] });
  });
  it('refuses a name without a value; a longer name is not a shorter one', () => {
    expect(() => toPositional('SELECT @missing', {})).toThrow('SQL_PARAM_MISSING missing');
    expect(toPositional('SELECT @id, @idx', { id: 1, idx: 2 }).text).toBe('SELECT $1, $2');
  });
  it('values: typed dates as UTC text, undefined as null, objects as JSON', () => {
    expect([paramValue(dateTimeParam('2026-12-09T01:02:03.004Z')), paramValue(dateParam('2026-12-09')), paramValue(undefined), paramValue({ a: [1] }), paramValue(dateParam(null))])
      .toEqual(['2026-12-09T01:02:03.004Z', '2026-12-09', null, '{"a":[1]}', null]);
  });
});

describe('pg-sql on PostgreSQL (PGlite)', () => {
  let db: TestDb;
  beforeAll(async () => {
    db = await pgliteDb();
    await db.script(`CREATE TABLE item (id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, public_id uuid NOT NULL DEFAULT gen_random_uuid(),
      name text NOT NULL, amount numeric(18,2), due date, made_at timestamptz NOT NULL DEFAULT now(), active boolean NOT NULL DEFAULT true, extra jsonb)`);
  });
  afterAll(() => db.close());

  it('insert with RETURNING, then read: the shapes the services expect', async () => {
    const made = await db.query<{ id: string; public_id: string }>(
      'INSERT INTO item (name, amount, due, made_at, extra) VALUES (@name, @amount, @due, @at, @extra) RETURNING id, public_id::text public_id',
      { name: 'A', amount: 12.5, due: dateParam('2026-12-31'), at: dateTimeParam('2026-12-09T01:02:03.004Z'), extra: { k: 1 } });
    expect(made.rowsAffected).toEqual([1]);
    expect(made.recordset[0].public_id).toMatch(/^[0-9a-f-]{36}$/);
    const row = (await db.query('SELECT id, name, amount, due, made_at, active, extra FROM item WHERE id=@id', { id: made.recordset[0].id })).recordset[0];
    expect(row).toMatchObject({ name: 'A', amount: 12.5, active: true, extra: { k: 1 } });
    expect([row.due.toISOString(), row.made_at.toISOString()]).toEqual(['2026-12-31T00:00:00.000Z', '2026-12-09T01:02:03.004Z']);
  });
  it('update counts the rows; a failed transaction leaves nothing', async () => {
    expect((await db.query('UPDATE item SET active=false WHERE name=@name', { name: 'nobody' })).rowsAffected).toEqual([0]);
    await expect(db.transaction(async q => { await q('INSERT INTO item (name) VALUES (@n)', { n: 'B' }); throw new Error('stop'); })).rejects.toThrow('stop');
    expect((await db.query('SELECT count(*)::int n FROM item WHERE name=@n', { n: 'B' })).recordset[0].n).toBe(0);
  });
});
