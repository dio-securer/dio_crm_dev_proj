import { columnsOf, expectedRelayTables } from './relay-tables';

describe('the relay tables of the documents (F13b-1)', () => {
  it('reads `name type` and ` !` for NOT NULL, keeping a comma inside brackets', () => {
    expect(columnsOf('id bigint !, amt decimal(18,6), nm nvarchar(100) !')).toEqual([
      { name: 'id', type: 'bigint', nullable: false }, { name: 'amt', type: 'decimal(18,6)', nullable: true }, { name: 'nm', type: 'nvarchar(100)', nullable: false }]);
    expect(() => columnsOf('id bigint ?')).toThrow(/bad relay column/);
  });
  it('holds the 24 tables of the documents, each with columns and an interface id; the receive tables carry intg_com', () => {
    const t = expectedRelayTables();
    expect(Object.keys(t)).toHaveLength(24);
    for (const [name, v] of Object.entries(t)) {
      expect(v.columns.length).toBeGreaterThan(3);
      expect(v.interface).toMatch(/^CRM_IF(RS|SO)_\d+(_\d+)?$/);
      expect(new Set(v.columns.map(c => c.name.toLowerCase())).size).toBe(v.columns.length);
      if (['SDE100_CRM', 'SDB150_CRM', 'DMA100_CRM'].includes(name)) expect(v.columns.map(c => c.name)).toContain('intg_com');
    }
  });
});
