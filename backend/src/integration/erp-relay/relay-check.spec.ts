import { expectedRelayTables } from './relay-tables';
import { checkRelay } from './relay-check';
import type { RelayColumn } from '@dio-crm/engine';

const server = { version: '15.0.4000.5', edition: 'Developer Edition', collation: 'Korean_Wansung_CI_AS', compatibility: 150 };
const readOnly = { select: true, insert: false, update: false, delete: false, execute: false, owner: false };
const SIZED = /^(\w+)\((\d+|max)\)$/, SCALED = /^(\w+)\((\d+),(\d+)\)$/;
/** The real columns exactly as the documents describe them. */
function asDocumented(): RelayColumn[] {
  return Object.entries(expectedRelayTables()).flatMap(([table, t]) => t.columns.map(c => {
    const s = SCALED.exec(c.type), z = SIZED.exec(c.type);
    if (s) return { table, column: c.name, type: s[1], length: null, precision: Number(s[2]), scale: Number(s[3]), nullable: c.nullable };
    if (z) return { table, column: c.name, type: z[1], length: z[2] === 'max' ? -1 : Number(z[2]), precision: null, scale: null, nullable: c.nullable };
    return { table, column: c.name, type: c.type, length: null, precision: null, scale: null, nullable: c.nullable };
  }));
}
const keys = Object.keys(expectedRelayTables()).map(table => ({ table, name: `pk_${table}`, primary: true, columns: ['co_cd'] }));
const db = (columns: RelayColumn[], permissions = readOnly, k = keys) => ({ permissions: async () => permissions, server: async () => server,
  columns: async () => columns, keys: async () => k });

describe('the relay structure check (F13b-1)', () => {
  it('passes a read-only account on tables as documented', async () => {
    const r = await checkRelay(db(asDocumented()));
    expect([r.verdict, r.readOnly, r.notes]).toEqual(['PASS', true, []]);
    expect(r.schema.tables).toBe(24);
  });
  it('fails on a missing table or column, and says when the account can write', async () => {
    const cols = asDocumented().filter(c => c.table !== 'SDE100_CRM' && !(c.table === 'DMA100_CRM' && c.column === 'intg_com'));
    const r = await checkRelay(db(cols, { ...readOnly, insert: true }));
    expect(r.verdict).toBe('FAIL');
    expect(r.schema.missingTables).toEqual(['SDE100_CRM']);
    expect(r.schema.missingColumns).toEqual(['DMA100_CRM.intg_com']);
    expect(r.readOnly).toBe(false);
    expect(r.notes.join(' ')).toMatch(/can write/);
  });
  it('lists the keys of each table and the tables without one (a note, not a failure)', async () => {
    const r = await checkRelay(db(asDocumented(), readOnly, keys.filter(k => k.table !== 'SDE100_CRM')));
    expect(r.verdict).toBe('PASS');
    expect(r.keys.DMA100_CRM).toEqual([{ table: 'DMA100_CRM', name: 'pk_DMA100_CRM', primary: true, columns: ['co_cd'] }]);
    expect(r.withoutKey).toEqual(['SDE100_CRM']);
    expect(r.notes.join(' ')).toMatch(/no primary or unique key/);
  });
  it('accepts the differences already seen on 158, and still reports a new one', async () => {
    const real = asDocumented().filter(c => !(c.table === 'SDE100_CRM' && c.column === 'co_cd') && !(c.table === 'PRICE_IF'))
      .map(c => (c.table === 'SDE100_CRM' && c.column === 'ex_rt' ? { ...c, precision: 18 } : c))
      .concat([{ table: 'SDB150_CRM', column: 'dlv_bc', type: 'varchar', length: 10, precision: null, scale: null, nullable: true }]);
    const r = await checkRelay(db(real));
    expect(r.schema.missingTables).toEqual([]);
    expect(r.schema.missingColumns).toEqual(['SDE100_CRM.co_cd']);
    expect([r.schema.typeDiffs, r.schema.extraColumns]).toEqual([[], []]);
    expect(r.known).toBe(3);
    expect(r.verdict).toBe('FAIL');
  });
  it('fails when the account cannot read', async () => {
    expect((await checkRelay(db(asDocumented(), { ...readOnly, select: false }))).verdict).toBe('FAIL');
  });
});
