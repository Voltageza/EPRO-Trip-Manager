// Run with:  npm test -w server
import test from 'node:test';
import assert from 'node:assert/strict';
import { tripTotals } from '../src/services/tripTotals.js';

const trips = [
  { role: 'to',    distance_km: 57.4, travel_min: 59, labour_min: 120 }, // office -> farm, 2 h on site
  { role: 'stock', distance_km: 12.0, travel_min: 15, labour_min: 30 },  // farm -> supplier (30 min there is NOT labour)
  { role: 'to',    distance_km: 12.1, travel_min: 16, labour_min: 90 },  // supplier -> farm, 1.5 h on site
  { role: 'home',  distance_km: 57.0, travel_min: 58, labour_min: 600 }, // farm -> office (overnight is NOT labour)
];

test('labour only counts time at the customer', () => {
  assert.equal(tripTotals(trips).labour_min, 210);
});

test('every trip counts as travel time and km', () => {
  const t = tripTotals(trips);
  assert.equal(t.travel_min, 59 + 15 + 16 + 58);
  assert.equal(t.km, 138.5);
});

test('each block gets its own km and time', () => {
  const t = tripTotals(trips);
  assert.deepEqual(t.to, { km: 69.5, travel_min: 75 });
  assert.deepEqual(t.stock, { km: 12, travel_min: 15 });
  assert.deepEqual(t.home, { km: 57, travel_min: 58 });
});

test('old trips without a role count as travel to the customer', () => {
  const t = tripTotals([{ distance_km: 10, travel_min: 12, labour_min: 45 }]);
  assert.equal(t.labour_min, 45);
  assert.equal(t.to.km, 10);
});

test('missing numbers and no trips give zeros', () => {
  assert.deepEqual(tripTotals([]), { km: 0, travel_min: 0, labour_min: 0, lunch_min: 0,
    to: { km: 0, travel_min: 0 }, stock: { km: 0, travel_min: 0 }, home: { km: 0, travel_min: 0 },
    private: { count: 0, stop_min: 0 } });
  assert.equal(tripTotals([{ role: 'to', labour_min: null }]).labour_min, 0);
});

// ---- Private stops and lunch (Dec 13) ----
test('a private stop: the drive is travel on the job, only the stop time is on no job', () => {
  const t = tripTotals([
    { role: 'to', distance_km: 50, travel_min: 50, labour_min: 60 },
    { role: 'private', distance_km: 3, travel_min: 6, labour_min: 20 }, // to the shop, 20 min there
  ]);
  assert.equal(t.km, 53);
  assert.equal(t.travel_min, 56);
  assert.equal(t.labour_min, 60);
  assert.deepEqual(t.private, { count: 1, stop_min: 20 });
  assert.deepEqual(t.to, { km: 53, travel_min: 56 }); // drive to the stop shows under Travel to customer
});

const visit = { role: 'to', distance_km: 10, travel_min: 15, labour_min: 240,
  end_time: '2026-07-31 09:00:00+02', next_start: '2026-07-31 13:00:00+02' }; // 09:00-13:00 on site

test('lunch inside customer time comes off the labour', () => {
  const t = tripTotals([visit], [{ start_at: '2026-07-31T12:00:00+02:00', end_at: '2026-07-31T12:30:00+02:00' }]);
  assert.equal(t.labour_min, 210);
  assert.equal(t.lunch_min, 30);
});

test('only the part of lunch inside customer time is taken off', () => {
  // lunch 12:45-13:30, on site until 13:00 -> 15 min off
  const t = tripTotals([visit], [{ start_at: '2026-07-31 12:45:00+02', end_at: '2026-07-31 13:30:00+02' }]);
  assert.equal(t.labour_min, 225);
  assert.equal(t.lunch_min, 15);
});

test('lunch outside customer time, or still running, changes nothing', () => {
  const t = tripTotals([visit], [
    { start_at: '2026-07-31T14:00:00+02:00', end_at: '2026-07-31T14:30:00+02:00' },
    { start_at: '2026-07-31T10:00:00+02:00', end_at: null },
  ]);
  assert.equal(t.labour_min, 240);
  assert.equal(t.lunch_min, 0);
});

test('labour never goes below zero', () => {
  const t = tripTotals([visit], [{ start_at: '2026-07-31T08:00:00+02:00', end_at: '2026-07-31T14:00:00+02:00' }]);
  assert.equal(t.labour_min, 0);
  assert.equal(t.lunch_min, 240);
});
