import test from 'node:test';
import assert from 'node:assert/strict';
import { aspectFit, zoomAt, panBy, screenToView, MIN_WIDTH } from '../viewport.js';

const close = (a, b) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) < 1e-9, `${a} vs ${b}`));

test('aspectFit grows the view to the screen shape and keeps it centred', () => {
  close(aspectFit([0, 0, 1200, 700], 1000, 1000), [0, -250, 1200, 1200]);
  close(aspectFit([0, 0, 1200, 700], 2400, 700), [-600, 0, 2400, 700]);
  assert.deepEqual(aspectFit([0, 0, 10, 10], 0, 500), [0, 0, 10, 10]);
});

test('zoomAt keeps the anchor point fixed and respects limits', () => {
  const v = zoomAt([0, 0, 1000, 500], 2, 250, 100);
  close(v, [125, 50, 500, 250]);
  assert.equal((250 - v[0]) / v[2], 250 / 1000);
  assert.equal(zoomAt([0, 0, 100, 50], 100, 0, 0)[2], MIN_WIDTH);
});

test('panBy moves without resizing and screenToView maps letterboxed points', () => {
  close(panBy([0, 0, 100, 50], 10, -5), [10, -5, 100, 50]);
  const p = screenToView([0, 0, 100, 100], { left: 10, top: 0, width: 200, height: 100 }, 60, 50);
  assert.deepEqual([p.x, p.y, p.scale], [0, 50, 1]);
});

test('workspace has zoom, pan, fullscreen, panel and mobile controls wired to the deployed module', async () => {
  const { readFileSync } = await import('node:fs');
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  for (const id of ['zoomIn', 'zoomOut', 'zoomFit', 'panTool', 'fullscreenBtn', 'toggleTools', 'toggleLayers', 'toolsPanel', 'layersPanel', 'welcome'])
    assert.match(html, new RegExp(`id="${id}"`), id);
  assert.match(html, /class="mobilebar"/);
  assert.match(readFileSync(new URL('../app.js', import.meta.url), 'utf8'), /from'\.\/viewport\.js'/);
});
