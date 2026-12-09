// F13b-1: comparing the relay DB's real table structure with the one the interface documents describe.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { compareRelaySchema, sqlTypeOf } = require('../dist');

const expected = {
  T1: { columns: [{ name: 'id', type: 'bigint', nullable: false }, { name: 'nm', type: 'nvarchar(100)', nullable: true }, { name: 'amt', type: 'decimal(18,6)', nullable: true }] },
  T2: { columns: [{ name: 'a', type: 'varchar(20)', nullable: false }] },
};
const col = (table, column, type, length, precision, scale, nullable) => ({ table, column, type, length, precision, scale, nullable });

test('sqlTypeOf writes a column type the way the documents do, ignoring case and spaces', () => {
  assert.equal(sqlTypeOf(col('T', 'c', 'NVARCHAR', 100, null, null, true)), 'nvarchar(100)');
  assert.equal(sqlTypeOf(col('T', 'c', 'nvarchar', -1, null, null, true)), 'nvarchar(max)');
  assert.equal(sqlTypeOf(col('T', 'c', 'decimal', null, 18, 6, true)), 'decimal(18,6)');
  assert.equal(sqlTypeOf(col('T', 'c', 'datetime', null, null, null, true)), 'datetime');
});

test('the same structure has no differences; column names compare without case', () => {
  const r = compareRelaySchema(expected, [
    col('t1', 'ID', 'bigint', null, 19, 0, false), col('T1', 'nm', 'nvarchar', 100, null, null, true), col('T1', 'amt', 'decimal', null, 18, 6, true),
    col('T2', 'a', 'varchar', 20, null, null, false),
  ]);
  assert.deepEqual(r, { tables: 2, missingTables: [], missingColumns: [], extraColumns: [], typeDiffs: [], nullDiffs: [] });
});

test('missing tables and columns, extra columns, other types and nullability are listed', () => {
  const r = compareRelaySchema(expected, [
    col('T1', 'id', 'int', null, 10, 0, true), col('T1', 'amt', 'decimal', null, 18, 2, true), col('T1', 'new_col', 'varchar', 10, null, null, true),
  ]);
  assert.deepEqual(r.missingTables, ['T2']);
  assert.deepEqual(r.missingColumns, ['T1.nm']);
  assert.deepEqual(r.extraColumns, ['T1.new_col']);
  assert.deepEqual(r.typeDiffs, [{ column: 'T1.amt', expected: 'decimal(18,6)', actual: 'decimal(18,2)' }, { column: 'T1.id', expected: 'bigint', actual: 'int' }]);
  assert.deepEqual(r.nullDiffs, [{ column: 'T1.id', expected: false, actual: true }]);
});

test('a document type written loosely (spaces, upper case, "bigInt") still matches', () => {
  const r = compareRelaySchema({ T: { columns: [{ name: 'x', type: 'Decimal (18, 6)', nullable: true }, { name: 'y', type: 'bigInt', nullable: true }] } },
    [col('T', 'x', 'decimal', null, 18, 6, true), col('T', 'y', 'bigint', null, 19, 0, true)]);
  assert.deepEqual(r.typeDiffs, []);
});
