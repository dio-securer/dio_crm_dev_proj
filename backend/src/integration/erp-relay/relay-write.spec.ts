// F13b-5: the INSERT the send writes on 158, built from the real column types: every value a parameter, dates from ISO
// text, numbers converted by the column's precision, the relay clock as GETDATE(), identity columns left out, a number
// column the CRM does not fill numbered under lock, and a column the table lacks stops the request.
import { RelayColumnMissing, insertSql, valueSql } from './relay-write.tsql';
import type { WriteColumn } from './relay-write.tsql';

const col = (column: string, type: string, more: Partial<WriteColumn> = {}): [string, WriteColumn] =>
  [column.toLowerCase(), { column, type, precision: 0, scale: 0, identity: false, ...more }];

describe('relay write SQL (F13b-5)', () => {
  it('converts each value by the real column type', () => {
    expect(valueSql(col('a', 'datetime')[1], '@p', '2026-12-01T00:00:00')).toBe('CONVERT(datetime, @p, 126)');
    expect(valueSql(col('a', 'date')[1], '@p', '2026-12-01T00:00:00')).toBe('CONVERT(date, @p, 126)');
    expect(valueSql(col('a', 'decimal', { precision: 18, scale: 6 })[1], '@p', 12.5)).toBe('CONVERT(decimal(18, 6), @p)');
    expect(valueSql(col('a', 'int')[1], '@p', 3)).toBe('CONVERT(int, @p)');
    expect(valueSql(col('a', 'nvarchar')[1], '@p', 'x')).toBe('@p');
    expect(valueSql(col('a', 'datetime')[1], '@p', { now: true })).toBe('GETDATE()');
    expect(valueSql(col('a', 'nvarchar')[1], '@p', null)).toBe('NULL');
  });

  it('writes the row with parameters only and numbers the id column under lock', () => {
    const cols = new Map([col('id', 'bigint'), col('U_Key', 'nvarchar'), col('open_dt', 'datetime'), col('itrg_cdt', 'datetime')]);
    const s = insertSql('dbo', { table: 'BCV100_CRM', values: { U_Key: "x'; DROP TABLE t; --", open_dt: '2020-03-01T00:00:00', itrg_cdt: { now: true } } }, cols, 'id', 'r0_');
    expect(s.text).toBe('INSERT INTO [dbo].[BCV100_CRM] ([U_Key], [open_dt], [itrg_cdt], [id]) SELECT @r0_0, CONVERT(datetime, @r0_1, 126), GETDATE(), '
      + '(SELECT ISNULL(MAX([id]), 0) + 1 FROM [dbo].[BCV100_CRM] WITH (UPDLOCK, HOLDLOCK))');
    expect(s.params).toEqual({ r0_0: "x'; DROP TABLE t; --", r0_1: '2020-03-01T00:00:00', r0_2: null });
  });

  it('leaves an identity column to the table', () => {
    const cols = new Map([col('id', 'bigint', { identity: true }), col('U_Key', 'nvarchar')]);
    expect(insertSql('dbo', { table: 'BCV100_CRM', values: { U_Key: 'k' } }, cols, 'id', 'r0_').text).toBe('INSERT INTO [dbo].[BCV100_CRM] ([U_Key]) SELECT @r0_0');
  });

  it('stops on a column the table lacks or a bad name', () => {
    const cols = new Map([col('U_Key', 'nvarchar')]);
    expect(() => insertSql('dbo', { table: 'SSF100_CRM', values: { U_Key: 'k', stat_bc1: 'x' } }, cols, undefined, 'r0_')).toThrow(RelayColumnMissing);
    expect(() => insertSql('dbo', { table: 'SSF100_CRM]; --', values: { U_Key: 'k' } }, cols, undefined, 'r0_')).toThrow('bad relay name');
  });
});
