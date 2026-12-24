import test from 'node:test';
import assert from 'node:assert/strict';
import { buildMesh, multiply, lookAt } from '../viewer3d.js';
import { modelPrisms, groundLevel } from '../engine.js';

test('walls with a window become three prisms per opening span plus solid spans', () => {
  const wall = { id: 'w', type: 'wall', name: 'x', layer: 'A-WALL', x: 0, y: 0, x2: 4, y2: 0, thickness: 0.2, z: 3,
    openings: [{ kind: 'window', offset: 1, width: 1, sill: 1, height: 1 }] };
  const prisms = modelPrisms([wall]);
  assert.deepEqual(prisms.map(p => [p.bottom, p.top]), [[0, 3], [0, 1], [2, 3], [0, 3]]);
  const mesh = buildMesh(prisms);
  assert.equal(mesh.positions.length / 9, prisms.length * 12, '12 triangles per box');
  assert.deepEqual(mesh.bounds.max.map(v => Math.round(v * 100) / 100), [4, 3, 0.1]);
});

test('levels raise elements, rooms without height become floor plates, walls get preview defaults', () => {
  const levels = [groundLevel, { id: 'l1', name: 'الأول', elevation: 3.2 }];
  const prisms = modelPrisms([
    { id: 'r', type: 'room', name: 'غرفة', layer: 'A-WALL', x: 0, y: 0, w: 4, h: 4, levelId: 'l1' },
    { id: 'w', type: 'wall', name: 'جدار', layer: 'A-WALL', x: 0, y: 0, x2: 4, y2: 0 },
    { id: 'c', type: 'cad', kind: 'circle', cx: 0, cy: 0, r: 1, x: -1, y: -1, w: 2, h: 2, name: 'x', layer: 'CAD-REF' },
  ], levels);
  assert.deepEqual(prisms.map(p => [p.id, p.bottom, Math.round(p.top * 100) / 100, Boolean(p.preview)]), [['r', 3.2, 3.23, false], ['w', 0, 3, true]]);
});

test('camera math: lookAt puts the target in front of the eye', () => {
  const view = lookAt([0, 0, 10], [0, 0, 0], [0, 1, 0]);
  const p = multiply(view, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  assert.equal(p[14], -10);
});
