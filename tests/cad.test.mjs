import test from 'node:test';
import assert from 'node:assert/strict';
import { makeCad, validCad, cleanCad, cadLength, arcFrom3, circleFrom3, nearestSnap, orthogonal, atDistance, moveShape, rotateShape, mirrorShape, offsetShape, wallHit, cadDxf } from '../cad.js';
import { valid, dxf } from '../engine.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);
const base = { id: 'c1', name: 'x', layer: 'CAD-REF', levelId: 'ground' };

test('annotation shapes validate, measure and keep a bounding box', () => {
  const poly = makeCad('polyline', { points: [[0, 0], [3, 0], [3, 4]] }, base);
  assert.ok(valid(poly));
  assert.equal(cadLength(poly), 7);
  assert.deepEqual([poly.x, poly.y, poly.w, poly.h], [0, 0, 3, 4]);
  assert.equal(cadLength(makeCad('polyline', { points: [[0, 0], [3, 0], [3, 4]], closed: true }, base)), 12);
  const circle = makeCad('circle', { cx: 1, cy: 1, r: 2 }, base);
  assert.ok(valid(circle));
  close(cadLength(circle), 4 * Math.PI);
  assert.equal(validCad(makeCad('circle', { cx: 1, cy: 1, r: 0 }, base)), false);
  assert.equal(validCad(makeCad('text', { cx: 0, cy: 0, text: '  ', size: 0.3 }, base)), false);
  assert.equal(validCad({ ...poly, points: [[0, 0], [0, 0]] }), false, 'zero length');
  assert.equal(validCad({ ...poly, points: [[0, 'x'], [1, 1]] }), false);
  assert.equal(cleanCad({ ...makeCad('text', { cx: 0, cy: 0, text: ' لوحة ', size: 0.3 }, base), extra: 'drop' }).text, 'لوحة');
});

test('arc through three points goes the way the middle point says', () => {
  const c = circleFrom3([0, 0], [1, 1], [2, 0]);
  close(c.cx, 1); close(c.cy, 0); close(c.r, 1);
  assert.equal(circleFrom3([0, 0], [1, 1], [2, 2]), null);
  const down = arcFrom3([0, 0], [1, 1], [2, 0]); // passes through +Y (screen down)
  close(cadLength(makeCad('arc', down, base)), Math.PI);
  assert.ok(down.a1 < 1e-6 || Math.abs(down.a1 - 180) < 1e-6);
  const mid = (down.a1 + ((down.a2 - down.a1 + 360) % 360) / 2) * Math.PI / 180;
  close(down.cy + down.r * Math.sin(mid), 1, 1e-6);
});

test('object snap prefers ends and finds midpoints and centres', () => {
  const wall = { id: 'w', type: 'wall', x: 0, y: 0, x2: 4, y2: 0 };
  const room = { id: 'r', type: 'room', x: 10, y: 10, w: 4, h: 2 };
  const circle = makeCad('circle', { cx: 20, cy: 20, r: 1 }, base);
  assert.deepEqual(nearestSnap({ x: 3.95, y: 0.05 }, [wall], 0.2), { x: 4, y: 0, kind: 'end' });
  assert.deepEqual(nearestSnap({ x: 2.1, y: 0 }, [wall], 0.2), { x: 2, y: 0, kind: 'mid' });
  assert.deepEqual(nearestSnap({ x: 12, y: 11.1 }, [room], 0.2), { x: 12, y: 11, kind: 'center' });
  assert.deepEqual(nearestSnap({ x: 20.05, y: 20 }, [circle], 0.2), { x: 20, y: 20, kind: 'center' });
  assert.equal(nearestSnap({ x: 7, y: 7 }, [wall, room], 0.2), null);
});

test('ortho and typed length place exact points', () => {
  assert.deepEqual(orthogonal({ x: 0, y: 0 }, { x: 5, y: 1 }), { x: 5, y: 0 });
  assert.deepEqual(orthogonal({ x: 0, y: 0 }, { x: 1, y: 5 }), { x: 0, y: 5 });
  assert.deepEqual(atDistance({ x: 1, y: 1 }, { x: 4, y: 5 }, 10), { x: 7, y: 9 });
  assert.equal(atDistance({ x: 0, y: 0 }, { x: 1, y: 0 }, 0), null);
});

test('move, rotate 90°, mirror and offset keep shapes valid', () => {
  const room = { id: 'r', type: 'room', name: 'غرفة', layer: 'A-WALL', x: 0, y: 0, w: 4, h: 2 };
  assert.deepEqual(moveShape(room, 1, 2), { ...room, x: 1, y: 2 });
  const turned = rotateShape(room, 2, 1, 90);
  assert.deepEqual([turned.x, turned.y, turned.w, turned.h], [1, -1, 2, 4]);
  assert.equal(rotateShape(room, 0, 0, 45), null, 'rooms only turn in quarter steps');
  const wall = { id: 'w', type: 'wall', name: 'جدار', layer: 'A-WALL', x: 0, y: 0, x2: 6, y2: 0, thickness: 0.2, z: 3,
    openings: [{ kind: 'door', offset: 1, width: 0.9, sill: 0, height: 2.1 }] };
  const mirrored = mirrorShape(wall, 'x', 3);
  assert.ok(valid(mirrored));
  assert.deepEqual([mirrored.x, mirrored.x2], [0, 6]);
  assert.equal(mirrored.openings[0].offset, 4.1);
  const off = offsetShape(wall, 3);
  assert.deepEqual([off.x, off.y, off.x2, off.y2], [0, 3, 6, 3]);
  const arc = makeCad('arc', { cx: 0, cy: 0, r: 1, a1: 0, a2: 90 }, base);
  const arcTurned = rotateShape(arc, 0, 0, 90);
  assert.deepEqual([arcTurned.a1, arcTurned.a2], [90, 180]);
  const arcMirror = mirrorShape(arc, 'x', 0);
  assert.deepEqual([arcMirror.a1, arcMirror.a2], [90, 180]);
  close(cadLength(arcMirror), Math.PI / 2);
});

test('wallHit measures along and across a wall', () => {
  const hit = wallHit({ x: 0, y: 0, x2: 10, y2: 0 }, { x: 4, y: 0.1 });
  close(hit.along, 4); close(hit.distance, 0.1);
});

test('DXF uses real CIRCLE, ARC, LWPOLYLINE and TEXT entities with CAD Y up', () => {
  const shapes = [
    makeCad('circle', { cx: 2, cy: 3, r: 1 }, base),
    makeCad('arc', { cx: 0, cy: 0, r: 2, a1: 0, a2: 90 }, base),
    makeCad('polyline', { points: [[0, 0], [1, 2]], closed: false }, base),
    makeCad('text', { cx: 1, cy: 1, text: 'مدخل', size: 0.3 }, base),
  ];
  const out = dxf(shapes).split('\r\n');
  for (const entity of ['CIRCLE', 'ARC', 'LWPOLYLINE', 'TEXT']) assert.ok(out.includes(entity), entity);
  const c = cadDxf(shapes[0], 'L');
  assert.equal(c[c.indexOf('20') + 1], -3);
  const a = cadDxf(shapes[1], 'L');
  assert.deepEqual([a[a.indexOf('50') + 1], a[a.indexOf('51') + 1]], [270, 0], 'screen 0→90° (downwards) is CAD 270→360°');
});
