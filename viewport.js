// Pure viewBox math for the drawing canvas: fit to screen shape, zoom around a point, pan.
// A view is [x, y, width, height] in SVG units.

export const MIN_WIDTH = 40;      // ~1 m across the screen at 40 px/m
export const MAX_WIDTH = 400000;  // ~10 km across

const finite = view => Array.isArray(view) && view.length === 4 && view.every(Number.isFinite) && view[2] > 0 && view[3] > 0;

// Grow the view (never shrink) so it has the container's aspect ratio, keeping it centred.
export function aspectFit(view, width, height) {
  if (!finite(view) || !(width > 0) || !(height > 0)) return view;
  const [x, y, w, h] = view;
  const target = width / height;
  if (w / h < target) {
    const nw = h * target;
    return [x - (nw - w) / 2, y, nw, h];
  }
  const nh = w / target;
  return [x, y - (nh - h) / 2, w, nh];
}

// factor > 1 zooms in. (cx, cy) stays fixed on screen.
export function zoomAt(view, factor, cx, cy) {
  if (!finite(view) || !(factor > 0)) return view;
  const [x, y, w, h] = view;
  let nw = w / factor;
  nw = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, nw));
  const scale = nw / w;
  const nh = h * scale;
  return [cx - (cx - x) * scale, cy - (cy - y) * scale, nw, nh];
}

// Move the view by (dx, dy) SVG units (content follows the finger: pass negative drag).
export function panBy(view, dx, dy) {
  if (!finite(view)) return view;
  return [view[0] + dx, view[1] + dy, view[2], view[3]];
}

// Convert a screen point to SVG units for a view shown in a box (meet fit, centred).
export function screenToView(view, box, clientX, clientY) {
  const [x, y, w, h] = view;
  const scale = Math.min(box.width / w, box.height / h);
  const offX = (box.width - w * scale) / 2;
  const offY = (box.height - h * scale) / 2;
  return { x: x + (clientX - box.left - offX) / scale, y: y + (clientY - box.top - offY) / scale, scale };
}
