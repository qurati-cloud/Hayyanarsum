import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { platformOf, isStandalone } from '../install.js';

const read = f => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const pngSize = f => { const b = readFileSync(new URL('../' + f, import.meta.url)); return [b.readUInt32BE(16), b.readUInt32BE(20)]; };

test('manifest is installable: name, standalone display, start_url, 192 and 512 icons that exist', () => {
  const m = JSON.parse(read('manifest.webmanifest'));
  assert.ok(m.name && m.short_name);
  assert.equal(m.display, 'standalone');
  assert.ok(m.start_url.startsWith('/'));
  for (const icon of m.icons) {
    assert.ok(existsSync(new URL('../' + icon.src, import.meta.url)), icon.src);
    const [w, h] = pngSize(icon.src);
    assert.equal(`${w}x${h}`, icon.sizes);
  }
  const sizes = m.icons.filter(i => i.purpose !== 'maskable').map(i => i.sizes);
  assert.ok(sizes.includes('192x192') && sizes.includes('512x512'));
  assert.ok(m.icons.some(i => i.purpose === 'maskable'));
});

test('index links the manifest, icons, install script, install button and iOS help', () => {
  const html = read('index.html');
  for (const needle of ['rel="manifest" href="manifest.webmanifest"', 'rel="apple-touch-icon"',
    'src="install.js"', 'id="installBtn"', 'id="iosInstall"', 'wamdah.ca']) assert.ok(html.includes(needle), needle);
  assert.match(html, /id="installBtn"[^>]*hidden/);
});

test('every precached file exists, is published by the Worker, and the custom domain is set', () => {
  const list = [...read('sw.js').match(/const PRECACHE = \[([\s\S]*?)\];/)[1].matchAll(/'([^']+)'/g)].map(m => m[1]);
  const ignored = read('.assetsignore').split('\n').map(l => l.trim()).filter(Boolean);
  for (const file of list.filter(f => f !== './')) {
    assert.ok(existsSync(new URL('../' + file, import.meta.url)), file);
    assert.ok(!ignored.some(rule => file === rule || file.startsWith(rule + '/')), 'excluded from assets: ' + file);
  }
  for (const secret of ['src', 'tests', 'schema.sql', 'wrangler.toml']) assert.ok(ignored.includes(secret), 'server file published: ' + secret);
  assert.match(read('wrangler.toml'), /pattern = "narsum\.wamdah\.ca", custom_domain = true/);
});

test('platform detection covers phones, desktops and iPadOS reporting as Mac', () => {
  assert.equal(platformOf('Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)'), 'ios');
  assert.equal(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5), 'ios');
  assert.equal(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0), 'macos');
  assert.equal(platformOf('Mozilla/5.0 (Linux; Android 14; Pixel 8)'), 'android');
  assert.equal(platformOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)'), 'windows');
});

test('standalone detection reads display-mode and the iOS navigator flag', () => {
  const win = (mode, standalone) => ({ matchMedia: q => ({ matches: q.includes(mode) }), navigator: { standalone } });
  assert.equal(isStandalone(win('standalone', false)), true);
  assert.equal(isStandalone(win('browser', true)), true);
  assert.equal(isStandalone(win('browser', false)), false);
});
