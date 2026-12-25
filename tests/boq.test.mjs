import test from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { boqQuantities, costBill, cleanRates, cleanCostSettings, boqWorkbook, WORK_ITEMS } from '../boq.js';

const wall = { id: 'w', type: 'wall', layer: 'A-WALL', name: 'جدار', levelId: 'ground', x: 0, y: 0, x2: 5, y2: 0, thickness: 0.2, z: 3,
  openings: [{ kind: 'door', offset: 0.5, width: 1, sill: 0, height: 2.1 }, { kind: 'window', offset: 2.5, width: 1.5, sill: 1, height: 1.2 }] };
const room = { id: 'r', type: 'room', layer: 'A-WALL', name: 'غرفة', levelId: 'ground', x: 0, y: 0, w: 4, h: 5 };
const bare = { id: 'b', type: 'wall', layer: 'A-WALL', name: 'جدار', levelId: 'ground', x: 0, y: 1, x2: 2, y2: 1 };

test('quantities by work item', () => {
  const { quantities: q, notes } = boqQuantities([wall, room, bare]);
  assert.equal(q['walls.length'], 7);
  assert.equal(q['walls.area'], 15 - 2.1 - 1.8);
  assert.equal(q['walls.plaster'], 2 * (15 - 3.9));
  assert.equal(q['doors.count'], 1);
  assert.equal(q['windows.count'], 1);
  assert.equal(q['windows.area'], 1.8);
  assert.equal(q['rooms.floor'], 20);
  assert.ok(Math.abs(q['walls.volume'] - 11.1 * 0.2) < 1e-6);
  assert.match(notes.join(), /بلا ارتفاع.*1/);
});

test('bill prices only entered rates and flags missing sources', () => {
  const { quantities } = boqQuantities([wall, room]);
  const rates = cleanRates({ 'rooms.floor': { rate: 100, source: 'عرض مورد', date: '2026-12-01' }, 'doors.count': { rate: 800 }, 'walls.area': { rate: -1 }, bogus: { rate: 5 } });
  assert.deepEqual(Object.keys(rates).sort(), ['doors.count', 'rooms.floor']);
  const bill = costBill(quantities, rates, { contingency: 10 });
  assert.equal(bill.subtotal, 2800);
  assert.equal(bill.contingencyAmount, 280);
  assert.equal(bill.vat, 15);
  assert.equal(bill.vatAmount, 462);
  assert.equal(bill.total, 3542);
  assert.equal(bill.lines.find(l => l.code === 'doors.count').flag, 'السعر بلا مصدر أو تاريخ');
  assert.ok(bill.unpriced > 0);
  assert.deepEqual(cleanCostSettings({ vat: 200 }), { contingency: 0, vat: 15 });
  assert.equal(WORK_ITEMS.length, new Set(WORK_ITEMS.map(i => i.code)).size);
});

test('workbook is a zip with an RTL sheet and formulas', async () => {
  const { quantities } = boqQuantities([wall, room]);
  const bill = costBill(quantities, { 'rooms.floor': { rate: 100, source: 'x', date: '2026-12-01' } });
  const zip = boqWorkbook(bill, { project: 'فيلا <A&B>', date: '2026-12-25' });
  const bytes = new Uint8Array(zip instanceof Blob ? await zip.arrayBuffer() : zip);
  assert.equal(bytes[0], 0x50); assert.equal(bytes[1], 0x4b);
  const text = new TextDecoder().decode(bytes);
  assert.match(text, /rightToLeft="1"/);
  assert.match(text, /<f>SUM\(F5:F\d+\)<\/f>/);
  assert.match(text, /فيلا &lt;A&amp;B&gt;/);
  if (process.env.BOQ_OUT) writeFileSync(process.env.BOQ_OUT, bytes);
});
