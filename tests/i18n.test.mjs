import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makeTranslator } from '../i18n.js';

const dict = JSON.parse(readFileSync(new URL('../i18n/dict.json', import.meta.url), 'utf8'));
const en = makeTranslator(dict, 0), fr = makeTranslator(dict, 1);

test('dictionary entries all have English and French', () => {
  for (const [k, v] of Object.entries(dict)) {
    assert.ok(Array.isArray(v) && v.length === 2 && v[0] && v[1], k);
    assert.ok(!/ذكاء اصطناعي/.test(v.join(' ')), 'use ai, not the Arabic phrase');
  }
  assert.ok(Object.keys(dict).length > 1300);
});

test('exact texts, numbers and spacing are translated', () => {
  assert.equal(en('مشاريعي'), 'My projects');
  assert.equal(fr('مشاريعي'), 'Mes projets');
  assert.equal(en('  حفظ محلي '), '  Save locally ');
  assert.equal(en('نُسخ العنصر وأُزيح 1 م.'), 'Element copied and offset by 1 m.');
  assert.equal(en('كلمة المرور قصيرة: ٨ أحرف على الأقل.'), 'Password too short: at least 8 characters.');
  assert.equal(en('Hello'), null);
});

test('composed messages fall back to translating each part', () => {
  assert.equal(en('الجدران: 5 · البلاطات: 1'), 'Walls: 5 · Slabs: 1');
  assert.equal(fr('الجدران: 5 · البلاطات: 1'), 'Murs: 5 · Dalles: 1');
  assert.equal(en('وضع تحديد'), 'Select mode');
  assert.equal(en('ترتيب غير معروف تماماً'), null, 'unknown texts stay untouched');
});
