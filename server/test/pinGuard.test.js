// Run with:  node --test server/test
import test from 'node:test';
import assert from 'node:assert/strict';
import { isValidPin, createPinGuard, teamOf, jobBelongsToTeam } from '../src/services/pinGuard.js';

test('PIN must be exactly 4 digits', () => {
  assert.equal(isValidPin('1234'), true);
  assert.equal(isValidPin('0000'), true);
  for (const bad of ['123', '12345', 'abcd', '12 4', '', null, undefined]) assert.equal(isValidPin(bad), false, String(bad));
});

test('5 wrong PINs lock the name for 5 minutes, then it opens again', () => {
  let clock = 0;
  const guard = createPinGuard({ now: () => clock });
  for (let i = 0; i < 4; i++) assert.equal(guard.fail('Rodney'), false);
  assert.equal(guard.lockedFor('Rodney'), 0);
  assert.equal(guard.fail('Rodney'), true);              // 5th wrong PIN locks
  assert.equal(guard.lockedFor('rodney'), 5 * 60 * 1000); // name case does not matter
  assert.equal(guard.lockedFor('Hans'), 0);               // other people are not locked
  clock += 5 * 60 * 1000;
  assert.equal(guard.lockedFor('Rodney'), 0);             // lock is over
});

test('a right PIN clears the wrong-PIN count', () => {
  const guard = createPinGuard({ now: () => 0 });
  for (let i = 0; i < 4; i++) guard.fail('Hans');
  guard.success('Hans');
  for (let i = 0; i < 4; i++) assert.equal(guard.fail('Hans'), false);
});

const teams = [
  { id: 1, lead: 'Rodney', helpers: ['Sipho'] },
  { id: 2, lead: 'Hans', helpers: [] },
];

test('teamOf finds leads and helpers', () => {
  assert.equal(teamOf('Rodney', teams).id, 1);
  assert.equal(teamOf('Sipho', teams).id, 1);
  assert.equal(teamOf('Hans', teams).id, 2);
  assert.equal(teamOf('Jaco', teams), null);
});

test('a team only gets its own jobs', () => {
  assert.equal(jobBelongsToTeam({ assigned_to: 'Rodney' }, teams[0]), true);
  assert.equal(jobBelongsToTeam({ assigned_to: 'Sipho' }, teams[0]), true);
  assert.equal(jobBelongsToTeam({ assigned_to: 'Hans' }, teams[0]), false);
  assert.equal(jobBelongsToTeam({ assigned_to: null }, teams[0]), false);
  assert.equal(jobBelongsToTeam({ assigned_to: 'Rodney' }, null), false);
  assert.equal(jobBelongsToTeam(undefined, teams[0]), false);
});
