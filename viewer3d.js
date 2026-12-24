// Interactive 3D viewer for Hayyanarsum, plain WebGL (no external library, works offline).
// Builds solid meshes from modelPrisms(): plan (x, y) → world (x, elevation, y).

const VS = `attribute vec3 p;attribute vec3 n;attribute vec3 c;uniform mat4 m;varying vec3 vn;varying vec3 vc;
void main(){gl_Position=m*vec4(p,1.);vn=n;vc=c;}`;
const FS = `precision mediump float;varying vec3 vn;varying vec3 vc;uniform vec3 l;uniform float flat_;
void main(){float d=max(dot(normalize(vn),l),0.);float k=mix(.42+.58*d,1.,flat_);gl_FragColor=vec4(vc*k,1.);}`;

const hex = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255);
const COLORS = { wall: '#ece6d8', slab: '#b9b2a4', room: '#cfe3d7', roomVolume: '#a9cdb8', selected: '#d9a441', preview: '#f3ead2' };

// ---- small matrix helpers (column-major, like WebGL) ----
export function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return [f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0];
}
export function ortho(w, h, near, far) {
  return [2 / w, 0, 0, 0, 0, 2 / h, 0, 0, 0, 0, -2 / (far - near), 0, 0, 0, -(far + near) / (far - near), 1];
}
export function lookAt(eye, target, up) {
  const sub = (a, b) => a.map((v, i) => v - b[i]);
  const norm = v => { const l = Math.hypot(...v) || 1; return v.map(x => x / l); };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const z = norm(sub(eye, target)), x = norm(cross(up, z)), y = cross(z, x);
  return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
}
export function multiply(a, b) {
  const o = new Array(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}

// Triangles (with face normals) and edge lines for a list of prisms.
export function buildMesh(prisms, selectedId = null, colorOf = () => null) {
  const pos = [], nor = [], col = [], lines = [];
  const bounds = { min: [Infinity, Infinity, Infinity], max: [-Infinity, -Infinity, -Infinity] };
  const tri = (a, b, c, color) => {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    let n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1; n = n.map(x => x / l);
    for (const p of [a, b, c]) { pos.push(...p); nor.push(...n); col.push(...color); p.forEach((x, i) => { bounds.min[i] = Math.min(bounds.min[i], x); bounds.max[i] = Math.max(bounds.max[i], x); }); }
  };
  for (const prism of prisms) {
    const color = hex(prism.id === selectedId ? COLORS.selected : colorOf(prism) || (prism.type === 'room' ? (prism.volume ? COLORS.roomVolume : COLORS.room) : prism.preview ? COLORS.preview : COLORS[prism.type]));
    const b = prism.base.map(([x, y]) => [x, prism.bottom, y]);
    const t = prism.base.map(([x, y]) => [x, prism.top, y]);
    const k = b.length;
    for (let i = 1; i < k - 1; i++) { tri(t[0], t[i + 1], t[i], color); tri(b[0], b[i], b[i + 1], color); }
    for (let i = 0; i < k; i++) {
      const j = (i + 1) % k;
      tri(b[i], b[j], t[j], color); tri(b[i], t[j], t[i], color);
      lines.push(...b[i], ...b[j], ...t[i], ...t[j], ...b[i], ...t[i]);
    }
  }
  return { positions: new Float32Array(pos), normals: new Float32Array(nor), colors: new Float32Array(col), lines: new Float32Array(lines), bounds, empty: !pos.length };
}

export function createViewer(canvas) {
  const gl = canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true });
  if (!gl) return null;
  const shader = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, shader(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
  const loc = { p: gl.getAttribLocation(prog, 'p'), n: gl.getAttribLocation(prog, 'n'), c: gl.getAttribLocation(prog, 'c'), m: gl.getUniformLocation(prog, 'm'), l: gl.getUniformLocation(prog, 'l'), flat: gl.getUniformLocation(prog, 'flat_') };
  const buf = { p: gl.createBuffer(), n: gl.createBuffer(), c: gl.createBuffer(), lp: gl.createBuffer(), ln: gl.createBuffer(), lc: gl.createBuffer() };
  let mesh = null;
  const cam = { yaw: -0.75, pitch: 0.6, dist: 30, target: [0, 0, 0], ortho: false };
  let needsFit = true;

  function upload(b, data) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); }
  function attr(b, location) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(location); gl.vertexAttribPointer(location, 3, gl.FLOAT, false, 0, 0); }

  function fit() {
    if (!mesh || mesh.empty) return;
    const { min, max } = mesh.bounds;
    cam.target = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    cam.dist = Math.max(8, Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) * 1.4);
    needsFit = false;
  }
  function matrix() {
    const w = canvas.width, h = canvas.height;
    const eye = [cam.target[0] + cam.dist * Math.cos(cam.pitch) * Math.sin(cam.yaw), cam.target[1] + cam.dist * Math.sin(cam.pitch), cam.target[2] + cam.dist * Math.cos(cam.pitch) * Math.cos(cam.yaw)];
    const up = Math.abs(cam.pitch) > 1.55 ? [Math.sin(cam.yaw) * -Math.sign(cam.pitch), 0, Math.cos(cam.yaw) * -Math.sign(cam.pitch)] : [0, 1, 0];
    const proj = cam.ortho ? ortho(cam.dist * w / h, cam.dist, 0.1, cam.dist * 10) : perspective(0.8, w / h, 0.1, cam.dist * 10);
    return multiply(proj, lookAt(eye, cam.target, up));
  }
  function draw() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clearColor(0.97, 0.97, 0.95, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (!mesh || mesh.empty) return;
    gl.useProgram(prog); gl.enable(gl.DEPTH_TEST); gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1);
    gl.uniformMatrix4fv(loc.m, false, new Float32Array(matrix()));
    const L = [0.45, 0.8, 0.35], ll = Math.hypot(...L);
    gl.uniform3f(loc.l, L[0] / ll, L[1] / ll, L[2] / ll);
    gl.uniform1f(loc.flat, 0);
    attr(buf.p, loc.p); attr(buf.n, loc.n); attr(buf.c, loc.c);
    gl.drawArrays(gl.TRIANGLES, 0, mesh.positions.length / 3);
    gl.uniform1f(loc.flat, 1);
    attr(buf.lp, loc.p); attr(buf.ln, loc.n); attr(buf.lc, loc.c);
    gl.drawArrays(gl.LINES, 0, mesh.lines.length / 3);
  }
  let frame = 0;
  const redraw = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(draw); };

  // ---- interaction: drag = orbit, shift/right/two fingers = pan, wheel/pinch = zoom ----
  const pointers = new Map();
  let last = null;
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); pointers.set(e.pointerId, [e.clientX, e.clientY]); last = null; });
  canvas.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) return;
    pointers.set(e.pointerId, [e.clientX, e.clientY]);
    const pts = [...pointers.values()];
    const mid = pts.length > 1 ? [(pts[0][0] + pts[1][0]) / 2, (pts[0][1] + pts[1][1]) / 2] : pts[0];
    const spread = pts.length > 1 ? Math.hypot(pts[0][0] - pts[1][0], pts[0][1] - pts[1][1]) : 0;
    if (last) {
      const dx = mid[0] - last.mid[0], dy = mid[1] - last.mid[1];
      if (pts.length > 1 || e.shiftKey || e.buttons === 2 || e.buttons === 4) {
        const s = cam.dist / canvas.clientHeight;
        const right = [Math.cos(cam.yaw), 0, -Math.sin(cam.yaw)];
        const upv = [-Math.sin(cam.pitch) * Math.sin(cam.yaw), Math.cos(cam.pitch), -Math.sin(cam.pitch) * Math.cos(cam.yaw)];
        cam.target = cam.target.map((v, i) => v - right[i] * dx * s + upv[i] * dy * s);
        if (pts.length > 1 && last.spread) cam.dist = Math.max(1, Math.min(5000, cam.dist * last.spread / spread));
      } else {
        cam.yaw -= dx * 0.008;
        cam.pitch = Math.max(-1.56, Math.min(1.56, cam.pitch + dy * 0.008));
      }
      redraw();
    }
    last = { mid, spread };
  });
  const up = e => { pointers.delete(e.pointerId); last = null; };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('wheel', e => { e.preventDefault(); cam.dist = Math.max(1, Math.min(5000, cam.dist * Math.exp(e.deltaY * 0.0015))); redraw(); }, { passive: false });
  new ResizeObserver(redraw).observe(canvas);

  return {
    update(prisms, selectedId) {
      mesh = buildMesh(prisms, selectedId);
      upload(buf.p, mesh.positions); upload(buf.n, mesh.normals); upload(buf.c, mesh.colors);
      const lineCount = mesh.lines.length / 3;
      upload(buf.lp, mesh.lines); upload(buf.ln, new Float32Array(lineCount * 3).fill(0)); upload(buf.lc, new Float32Array(lineCount * 3).fill(0.32));
      if (needsFit) fit();
      redraw();
      return mesh;
    },
    view(name) {
      cam.ortho = name === 'top' || name === 'front' || name === 'side';
      if (name === 'top') { cam.yaw = 0; cam.pitch = 1.56; }
      if (name === 'front') { cam.yaw = 0; cam.pitch = 0; }
      if (name === 'side') { cam.yaw = Math.PI / 2; cam.pitch = 0; }
      if (name === 'iso') { cam.yaw = -0.75; cam.pitch = 0.6; }
      fit(); redraw();
    },
    fit() { fit(); redraw(); },
    snapshot: () => canvas.toDataURL('image/png'),
  };
}
