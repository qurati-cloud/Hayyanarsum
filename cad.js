// Pure CAD geometry for Hayyanarsum: annotation shapes (polyline, circle, arc, text),
// object snapping, transforms (move, rotate, mirror, offset) and DXF records.
// Coordinates are metres on the screen plan (Y grows downwards, like the canvas).

export const CAD_KINDS = ['polyline', 'circle', 'arc', 'text'];
const fin = v => Number.isFinite(v) && Math.abs(v) <= 1e7;
const round = v => Math.round(v * 1e6) / 1e6;
const deg = r => (r * 180) / Math.PI;
const rad = d => (d * Math.PI) / 180;
const norm = a => ((a % 360) + 360) % 360;

export function cadBounds(s) {
  if (s.kind === 'polyline') {
    const xs = s.points.map(p => p[0]); const ys = s.points.map(p => p[1]);
    const x = Math.min(...xs), y = Math.min(...ys);
    return { x, y, w: Math.max(Math.max(...xs) - x, 1e-6), h: Math.max(Math.max(...ys) - y, 1e-6) };
  }
  if (s.kind === 'circle' || s.kind === 'arc') return { x: s.cx - s.r, y: s.cy - s.r, w: 2 * s.r, h: 2 * s.r };
  const w = Math.max(s.size * 0.6 * [...s.text].length, s.size);
  return { x: s.cx, y: s.cy - s.size, w, h: s.size };
}

export function makeCad(kind, fields, base = {}) {
  const shape = { ...base, type: 'cad', kind, ...fields };
  return { ...shape, ...cadBounds(shape) };
}

export function validCad(s) {
  if (!s || s.type !== 'cad' || !CAD_KINDS.includes(s.kind)) return false;
  if (s.kind === 'polyline') {
    return Array.isArray(s.points) && s.points.length >= 2 && s.points.length <= 2000 &&
      s.points.every(p => Array.isArray(p) && p.length === 2 && fin(p[0]) && fin(p[1])) &&
      polylineLength(s) > 0;
  }
  if (!fin(s.cx) || !fin(s.cy)) return false;
  if (s.kind === 'circle') return fin(s.r) && s.r > 0;
  if (s.kind === 'arc') return fin(s.r) && s.r > 0 && fin(s.a1) && fin(s.a2) && norm(s.a2 - s.a1) > 1e-6;
  return typeof s.text === 'string' && s.text.trim().length > 0 && s.text.length <= 500 && fin(s.size) && s.size > 0 && s.size <= 100;
}

export function cleanCad(s) {
  const base = { id: s.id, type: 'cad', kind: s.kind, name: String(s.name).slice(0, 160), layer: s.layer, levelId: s.levelId };
  if (s.kind === 'polyline') return makeCad('polyline', { points: s.points.map(([x, y]) => [x, y]), closed: s.closed === true }, base);
  if (s.kind === 'circle') return makeCad('circle', { cx: s.cx, cy: s.cy, r: s.r }, base);
  if (s.kind === 'arc') return makeCad('arc', { cx: s.cx, cy: s.cy, r: s.r, a1: norm(s.a1), a2: norm(s.a2) }, base);
  return makeCad('text', { cx: s.cx, cy: s.cy, text: s.text.trim().slice(0, 500), size: s.size }, base);
}

export function polylineLength(s) {
  let total = 0;
  const pts = s.closed ? [...s.points, s.points[0]] : s.points;
  for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return total;
}
export function cadLength(s) {
  if (s.kind === 'polyline') return polylineLength(s);
  if (s.kind === 'circle') return 2 * Math.PI * s.r;
  if (s.kind === 'arc') return rad(norm(s.a2 - s.a1)) * s.r;
  return 0;
}
// Angles are measured on screen: 0° = +X, growing towards +Y (clockwise as seen).
const at = (s, a) => [s.cx + s.r * Math.cos(rad(a)), s.cy + s.r * Math.sin(rad(a))];

// Circle through three points; null when they are collinear.
export function circleFrom3(p1, p2, p3) {
  const [ax, ay] = p1, [bx, by] = p2, [cx, cy] = p3;
  const d = 2 * (ax * (by - cy) + bx * (cy - ay) + cx * (ay - by));
  if (Math.abs(d) < 1e-9) return null;
  const a2 = ax * ax + ay * ay, b2 = bx * bx + by * by, c2 = cx * cx + cy * cy;
  const ux = (a2 * (by - cy) + b2 * (cy - ay) + c2 * (ay - by)) / d;
  const uy = (a2 * (cx - bx) + b2 * (ax - cx) + c2 * (bx - ax)) / d;
  return { cx: ux, cy: uy, r: Math.hypot(ax - ux, ay - uy) };
}
// Arc from start, through a middle point, to end.
export function arcFrom3(start, mid, end) {
  const c = circleFrom3(start, mid, end);
  if (!c) return null;
  const ang = p => norm(deg(Math.atan2(p[1] - c.cy, p[0] - c.cx)));
  let a1 = ang(start), a2 = ang(end);
  const am = ang(mid);
  if (norm(am - a1) > norm(a2 - a1)) [a1, a2] = [a2, a1];
  return { ...c, a1, a2 };
}

export function arcPath(s, scale = 1) {
  const [x1, y1] = at(s, s.a1), [x2, y2] = at(s, s.a2);
  const sweep = norm(s.a2 - s.a1);
  return `M ${x1 * scale} ${y1 * scale} A ${s.r * scale} ${s.r * scale} 0 ${sweep > 180 ? 1 : 0} 1 ${x2 * scale} ${y2 * scale}`;
}

// ---- snapping ----
const rectCorners = s => [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]];
export function snapPoints(shapes) {
  const out = [];
  const add = (x, y, kind) => out.push({ x, y, kind });
  for (const s of shapes) {
    if (s.type === 'wall' || s.type === 'cadLine') {
      add(s.x, s.y, 'end'); add(s.x2, s.y2, 'end'); add((s.x + s.x2) / 2, (s.y + s.y2) / 2, 'mid');
    } else if (s.type === 'room' || s.type === 'slab') {
      const c = rectCorners(s);
      c.forEach(([x, y]) => add(x, y, 'end'));
      c.forEach(([x, y], i) => { const [x2, y2] = c[(i + 1) % 4]; add((x + x2) / 2, (y + y2) / 2, 'mid'); });
      add(s.x + s.w / 2, s.y + s.h / 2, 'center');
    } else if (s.type === 'cad') {
      if (s.kind === 'polyline') {
        const pts = s.closed ? [...s.points, s.points[0]] : s.points;
        s.points.forEach(([x, y]) => add(x, y, 'end'));
        for (let i = 1; i < pts.length; i++) add((pts[i][0] + pts[i - 1][0]) / 2, (pts[i][1] + pts[i - 1][1]) / 2, 'mid');
      } else if (s.kind === 'circle') {
        add(s.cx, s.cy, 'center');
        for (const a of [0, 90, 180, 270]) add(...at(s, a), 'quadrant');
      } else if (s.kind === 'arc') {
        add(s.cx, s.cy, 'center'); add(...at(s, s.a1), 'end'); add(...at(s, s.a2), 'end');
        add(...at(s, s.a1 + norm(s.a2 - s.a1) / 2), 'mid');
      } else add(s.cx, s.cy, 'end');
    }
  }
  return out;
}
const PRIORITY = { end: 0, center: 1, mid: 2, quadrant: 3 };
export function nearestSnap(point, shapes, tolerance) {
  let best = null;
  for (const p of snapPoints(shapes)) {
    const d = Math.hypot(p.x - point.x, p.y - point.y);
    if (d > tolerance) continue;
    if (!best || d < best.d - 1e-9 || (Math.abs(d - best.d) <= 1e-9 && PRIORITY[p.kind] < PRIORITY[best.kind])) best = { ...p, d };
  }
  return best && { x: round(best.x), y: round(best.y), kind: best.kind };
}
export function orthogonal(start, point) {
  return Math.abs(point.x - start.x) >= Math.abs(point.y - start.y) ? { x: point.x, y: start.y } : { x: start.x, y: point.y };
}
// Point at a typed distance from start in the direction of the pointer.
export function atDistance(start, toward, distance) {
  const dx = toward.x - start.x, dy = toward.y - start.y;
  const len = Math.hypot(dx, dy);
  if (!(distance > 0)) return null;
  if (len < 1e-9) return { x: round(start.x + distance), y: start.y };
  return { x: round(start.x + (dx / len) * distance), y: round(start.y + (dy / len) * distance) };
}

// ---- transforms (return new shapes; ids are kept, callers assign new ids for copies) ----
const mapPoint = (shape, f) => {
  if (shape.type === 'wall' || shape.type === 'cadLine') {
    const [x, y] = f(shape.x, shape.y), [x2, y2] = f(shape.x2, shape.y2);
    return { ...shape, x: round(x), y: round(y), x2: round(x2), y2: round(y2) };
  }
  if (shape.type === 'cad') {
    if (shape.kind === 'polyline') return makeCad('polyline', { points: shape.points.map(([x, y]) => f(x, y).map(round)) }, shape);
    const [cx, cy] = f(shape.cx, shape.cy);
    return makeCad(shape.kind, { cx: round(cx), cy: round(cy) }, shape);
  }
  const corners = rectCorners(shape).map(([x, y]) => f(x, y));
  const xs = corners.map(c => c[0]), ys = corners.map(c => c[1]);
  const x = Math.min(...xs), y = Math.min(...ys);
  return { ...shape, x: round(x), y: round(y), w: round(Math.max(...xs) - x), h: round(Math.max(...ys) - y) };
};

export const moveShape = (shape, dx, dy) => mapPoint(shape, (x, y) => [x + dx, y + dy]);

// Rotation by 90° steps keeps rectangles axis-aligned (rooms and slabs stay rectangles).
export function rotateShape(shape, cx, cy, degrees) {
  const r = rad(degrees), c = Math.cos(r), s = Math.sin(r);
  const quarter = Math.abs(norm(degrees) % 90) < 1e-9;
  if ((shape.type === 'room' || shape.type === 'slab') && !quarter) return null;
  if ((shape.type === 'room' || shape.type === 'slab') && shape.type === 'slab' && shape.cutouts?.length && norm(degrees) !== 0) return null;
  const turned = mapPoint(shape, (x, y) => [cx + (x - cx) * c - (y - cy) * s, cy + (x - cx) * s + (y - cy) * c]);
  if (shape.type === 'cad' && shape.kind === 'arc') return makeCad('arc', { a1: norm(shape.a1 + degrees), a2: norm(shape.a2 + degrees) }, turned);
  return turned;
}

// Mirror across a vertical (axis 'x' at value) or horizontal (axis 'y') line.
export function mirrorShape(shape, axis, value) {
  if (shape.type === 'slab' && shape.cutouts?.length) return null;
  const flipped = mapPoint(shape, (x, y) => (axis === 'x' ? [2 * value - x, y] : [x, 2 * value - y]));
  if (shape.type === 'wall' && shape.openings?.length) {
    // Openings are measured from the wall start; keep them on the same physical side.
    return { ...flipped, x: flipped.x2, y: flipped.y2, x2: flipped.x, y2: flipped.y,
      openings: shape.openings.map(o => ({ ...o, offset: round(Math.hypot(shape.x2 - shape.x, shape.y2 - shape.y) - o.offset - o.width) })) };
  }
  if (shape.type === 'cad' && shape.kind === 'arc') {
    const a1 = axis === 'x' ? norm(180 - shape.a2) : norm(-shape.a2);
    const a2 = axis === 'x' ? norm(180 - shape.a1) : norm(-shape.a1);
    return makeCad('arc', { a1, a2 }, flipped);
  }
  return flipped;
}

// Parallel copy of a straight wall or line at a signed distance (left of the drawing direction is positive).
export function offsetShape(shape, distance) {
  if (!(shape.type === 'wall' || shape.type === 'cadLine') || !Number.isFinite(distance) || distance === 0) return null;
  const len = Math.hypot(shape.x2 - shape.x, shape.y2 - shape.y);
  if (len === 0) return null;
  const nx = -(shape.y2 - shape.y) / len, ny = (shape.x2 - shape.x) / len;
  return moveShape(shape, nx * distance, ny * distance);
}

export function shapeCenter(shape) {
  if (shape.type === 'wall' || shape.type === 'cadLine') return { x: (shape.x + shape.x2) / 2, y: (shape.y + shape.y2) / 2 };
  if (shape.type === 'cad' && shape.kind !== 'polyline') return { x: shape.cx, y: shape.cy };
  return { x: shape.x + shape.w / 2, y: shape.y + shape.h / 2 };
}

// Where along a wall a point falls (metres from the wall start) and how far it is from the wall axis.
export function wallHit(wall, point) {
  const dx = wall.x2 - wall.x, dy = wall.y2 - wall.y;
  const len2 = dx * dx + dy * dy;
  if (!len2) return null;
  const t = Math.max(0, Math.min(1, ((point.x - wall.x) * dx + (point.y - wall.y) * dy) / len2));
  return { along: t * Math.sqrt(len2), distance: Math.hypot(wall.x + t * dx - point.x, wall.y + t * dy - point.y) };
}

// ---- DXF (screen Y is flipped to CAD's upward Y) ----
export function cadDxf(shape, layer) {
  const r = [];
  if (shape.kind === 'polyline') {
    r.push('0', 'LWPOLYLINE', '100', 'AcDbEntity', '8', layer, '100', 'AcDbPolyline', '90', shape.points.length, '70', shape.closed ? 1 : 0);
    for (const [x, y] of shape.points) r.push('10', x, '20', -y);
  } else if (shape.kind === 'circle') {
    r.push('0', 'CIRCLE', '100', 'AcDbEntity', '8', layer, '100', 'AcDbCircle', '10', shape.cx, '20', -shape.cy, '30', 0, '40', shape.r);
  } else if (shape.kind === 'arc') {
    // Flipping Y turns screen-clockwise into CAD-counter-clockwise: swap and negate.
    r.push('0', 'ARC', '100', 'AcDbEntity', '8', layer, '100', 'AcDbCircle', '10', shape.cx, '20', -shape.cy, '30', 0, '40', shape.r,
      '100', 'AcDbArc', '50', norm(-shape.a2), '51', norm(-shape.a1));
  } else {
    r.push('0', 'TEXT', '100', 'AcDbEntity', '8', layer, '100', 'AcDbText', '10', shape.cx, '20', -shape.cy, '30', 0, '40', shape.size,
      '1', shape.text.replace(/[\r\n]+/g, ' '), '100', 'AcDbText');
  }
  return r;
}
