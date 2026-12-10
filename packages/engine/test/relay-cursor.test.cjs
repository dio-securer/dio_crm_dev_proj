// F13b-2: the read position of a relay table (itrg_cdt, the time ERP wrote the row, relay server local time).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { nextCursor, stampMinus, isStamp } = require('../dist');

test('a stamp is the 23-character ISO form the relay query writes (CONVERT 126, padded to milliseconds)', () => {
  assert.equal(isStamp('2026-12-09T10:00:00.000'), true);
  assert.equal(isStamp('2026-12-09T10:00:00'), false);
  assert.equal(isStamp('2026-12-09 10:00:00.000'), false);
});

test('stampMinus subtracts milliseconds across days, months and years', () => {
  assert.equal(stampMinus('2026-12-09T10:00:00.000', 30 * 60000), '2026-12-09T09:30:00.000');
  assert.equal(stampMinus('2027-01-01T00:10:00.250', 20 * 60000), '2026-12-31T23:50:00.250');
});

test('the position moves to the newest row seen, but never closer to now than the lag, and never back', () => {
  const now = '2026-12-09T10:00:00.000', lag = 30 * 60000;
  assert.equal(nextCursor(null, '2026-12-09T09:00:00.000', now, lag), '2026-12-09T09:00:00.000');
  assert.equal(nextCursor('2026-12-09T08:00:00.000', '2026-12-09T09:59:00.000', now, lag), '2026-12-09T09:30:00.000');
  assert.equal(nextCursor('2026-12-09T09:40:00.000', '2026-12-09T09:59:00.000', now, lag), '2026-12-09T09:40:00.000');
  assert.equal(nextCursor('2026-12-09T09:00:00.000', null, now, lag), '2026-12-09T09:00:00.000');
  assert.equal(nextCursor(null, null, now, lag), null);
});

test('a malformed stamp is refused, so a wrong position is never stored', () => {
  assert.throws(() => nextCursor(null, '2026-12-09 09:00', '2026-12-09T10:00:00.000', 0), /stamp/);
  assert.throws(() => stampMinus('x', 1), /stamp/);
});
