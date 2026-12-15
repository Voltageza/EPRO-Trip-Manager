import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readBoq, cleanBoq, compareBoq } from '../src/services/boq.js';

const stock = [
  { code: 'SOLAR41', description: 'SOLAR SPLICE JOINER AA' },
  { code: 'VICTRON7', description: 'INVERTER VICTRON' },
  { code: 'SOLAR', description: 'SOLAR' },
  { code: 'CIR10', description: 'CIR/BREAKER S/P 3KA 32A ONESTO' },
];

test('reads tab-separated lines copied from a sales order, with prices', () => {
  const rows = readBoq('Code\tDescription\tQty\tPrice\nVICTRON7\tINVERTER VICTRON\t1\t25000.00\nSOLAR41\tSOLAR SPLICE JOINER AA\t12\tR 15.50', stock);
  assert.deepEqual(rows, [
    { code: 'VICTRON7', description: 'INVERTER VICTRON', qty: 1 },
    { code: 'SOLAR41', description: 'SOLAR SPLICE JOINER AA', qty: 12 },
  ]);
});

test('reads "3 x item", "item x2", plain lines and matches descriptions', () => {
  const rows = readBoq('3 x Panel 550W JA\nCIR/BREAKER S/P 3KA 32A ONESTO x2\nEarth spike\n\nTOTAL 12000', stock);
  assert.deepEqual(rows, [
    { code: '', description: 'Panel 550W JA', qty: 3 },
  { code: 'CIR10', description: 'CIR/BREAKER S/P 3KA 32A ONESTO', qty: 2 },
    { code: '', description: 'Earth spike', qty: 1 },
  ]);
});

test('same item twice adds up; cleanBoq drops bad rows', () => {
  assert.equal(readBoq('SOLAR41 4\nSOLAR41 6', stock)[0].qty, 10);
  assert.deepEqual(cleanBoq([{ code: 'X', description: 'A', qty: '2' }, { description: '', qty: 1 }, { description: 'B', qty: 0 }]), [{ code: 'X', description: 'A', qty: 2 }]);
});

test('compares planned with used, and lists used items not on the BOQ', () => {
  const r = compareBoq(
    [{ code: 'SOLAR41', description: 'S', qty: 10 }, { code: '', description: 'Earth spike', qty: 1 }, { code: 'CIR10', description: 'C', qty: 2 }],
    [{ code: 'SOLAR41', description: 'S', qty: 6 }, { code: 'SOLAR41', description: 'S', qty: 6 }, { code: '', description: 'earth spike', qty: 1 }, { code: 'VICTRON7', description: 'V', qty: 1 }],
  );
  assert.deepEqual(r.rows.map(x => [x.planned, x.used, x.diff]), [[10, 12, 2], [1, 1, 0], [2, 0, -2]]);
  assert.deepEqual(r.extra.map(x => [x.code, x.used]), [['VICTRON7', 1]]);
});

test('a plain word that happens to be a stock code is not taken as the code', () => {
  assert.deepEqual(readBoq('12 x JA Solar 550W panel\nSOLAR41 Joiner 4', stock), [
    { code: '', description: 'JA Solar 550W panel', qty: 12 },
    { code: 'SOLAR41', description: 'SOLAR SPLICE JOINER AA', qty: 4 },
  ]);
});

test('typed Other stock (code OTHER) is matched on its description', () => {
  const r = compareBoq([{ code: '', description: 'Earth spike', qty: 2 }],
    [{ code: 'OTHER', description: 'Earth spike', qty: 2 }, { code: 'OTHER', description: 'Cable ties', qty: 1 }]);
  assert.deepEqual(r.rows.map(x => x.diff), [0]);
  assert.deepEqual(r.extra.map(x => x.description), ['Cable ties']);
});
