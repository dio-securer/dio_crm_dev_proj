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
const db = (columns: RelayColumn[], permissions = readOnly) => ({ permissions: async () => permissions, server: async () => server, columns: async () => columns });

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
  it('fails when the account cannot read', async () => {
    expect((await checkRelay(db(asDocumented(), { ...readOnly, select: false }))).verdict).toBe('FAIL');
  });
});
