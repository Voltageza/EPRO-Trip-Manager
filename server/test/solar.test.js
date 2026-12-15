// Run with:  npm test -w server
import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeSolar, rmaDaysWaiting, rmaOverdue } from '../src/services/solar.js';

test('keeps known fields, ignores unknown ones', () => {
  const s = mergeSolar('{"make":"Sunsynk"}', { model: ' 8kW ', hacker: 'x', fault_types: ['battery', 'nonsense'] });
  assert.deepEqual(s, { make: 'Sunsynk', model: '8kW', fault_types: ['battery'] });
});

test('a new RMA step is dated and kept in the history', () => {
  let s = mergeSolar('{}', { rma_status: 'logged' }, '2026-12-01T08:00:00Z');
  s = mergeSolar(JSON.stringify(s), { rma_status: 'sent' }, '2026-12-02T08:00:00Z');
  assert.equal(s.rma_status, 'sent');
  assert.equal(s.rma_status_at, '2026-12-02T08:00:00Z');
  assert.deepEqual(s.rma_history.map(h => h.status), ['logged', 'sent']);
  // same step again does not add history
  s = mergeSolar(JSON.stringify(s), { rma_status: 'sent' }, '2026-12-05T08:00:00Z');
  assert.equal(s.rma_history.length, 2);
  assert.equal(s.rma_status_at, '2026-12-02T08:00:00Z');
});

test('unknown RMA step is refused', () => {
  assert.throws(() => mergeSolar('{}', { rma_status: 'lost' }));
});

test('waiting days only count while with the supplier', () => {
  const now = Date.parse('2026-12-20T08:00:00Z');
  assert.equal(rmaDaysWaiting({ rma_status: 'sent', rma_status_at: '2026-12-02T08:00:00Z' }, now), 18);
  assert.equal(rmaDaysWaiting({ rma_status: 'received', rma_status_at: '2026-12-02T08:00:00Z' }, now), null);
  assert.equal(rmaOverdue({ rma_status: 'awaiting', rma_status_at: '2026-12-02T08:00:00Z' }, now), true);
  assert.equal(rmaOverdue({ rma_status: 'awaiting', rma_status_at: '2026-12-15T08:00:00Z' }, now), false);
});
