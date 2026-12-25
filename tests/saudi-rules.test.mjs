import test from 'node:test';
import assert from 'node:assert/strict';
import { RULES, SOURCES, rulesFor, villaFrontSetback, villaParking, edgeSetback } from '../saudi-rules.js';
import { saudiProjectReview } from '../engine.js';

test('every rule names an official source, clause and status', () => {
  const ids = new Set();
  for (const rule of RULES) {
    assert.ok(!ids.has(rule.id)); ids.add(rule.id);
    assert.ok(SOURCES[rule.source]?.url.startsWith('https://momah.gov.sa/'));
    assert.ok(rule.clause && rule.rule && rule.title);
    assert.ok(['verified', 'extracted'].includes(rule.status));
    if (rule.status === 'verified') assert.ok(rule.confirm.length > 0);
    for (const key of rule.confirm) assert.ok(SOURCES[key]);
  }
  assert.ok(rulesFor('villa').every(r => r.building !== 'apartment'));
  assert.ok(rulesFor('mixed-apartment').some(r => r.building === 'apartment'));
});

test('villa requirement functions', () => {
  assert.deepEqual(villaFrontSetback(10), { minimum: 3, rule: 'villa.setback.front' });
  assert.equal(villaFrontSetback(20).minimum, 4);
  assert.equal(villaFrontSetback(30).minimum, 6);
  assert.equal(villaFrontSetback(0), null);
  assert.equal(villaParking(400), 1);
  assert.equal(villaParking(401), 2);
  assert.equal(villaParking(300, 3), 3);
  assert.equal(edgeSetback('villa', 'neighbor').minimum, 1.5);
  assert.equal(edgeSetback('apartment', 'neighbor', { floorCount: 6 }).minimum, 3);
  assert.equal(edgeSetback('villa', 'street', { streetWidth: 8 }).minimum, 2);
  assert.equal(edgeSetback('villa', 'other'), null);
});

test('villa review compares inputs and marks unknown edges for review', () => {
  const results = saudiProjectReview({ workType: 'new', buildingType: 'villa', municipality: 'أمانة الرياض', parcelReference: '1',
    landArea: 500, groundArea: 390, upperArea: 360, roofArea: 200, roofBaseArea: 360, streetWidth: 20, frontSetback: 3.5, parking: 1,
    edges: [{ name: 'شرق', kind: 'neighbor', setback: 1.2 }, { name: 'ممر', kind: 'other', setback: 2 }] }, 'الرياض');
  const by = t => results.find(r => r.title.includes(t));
  assert.match(by('الدور الأرضي للفيلا').message, /78\.00%.*تتجاوز/);
  assert.match(by('الارتداد الأمامي').message, /4\.00 م.*أقل من الحد.*النص الرسمي/);
  assert.match(by('مواقف الفيلا').message, /المطلوب: 2/);
  assert.match(by('شرق').message, /1\.50 م/);
  assert.equal(by('ممر').status, 'review');
});
