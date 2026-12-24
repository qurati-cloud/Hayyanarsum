import test from 'node:test';
import assert from 'node:assert/strict';
import worker, { cleanup, sha, hashPassword, checkPassword } from '../src/worker.js';
import { cleanProgram, programText } from '../src/ai.js';
import { extractBrief, extractBriefRooms, extractBriefSetbacks } from '../project-brief.js';
import { fakeEnv } from './fake-cf.mjs';

const DAY = 86400000;
function client(env) {
  let token = '';
  const call = async (method, path, data, ip = '1.2.3.4') => {
    const headers = { 'cf-connecting-ip': ip };
    if (token) headers.authorization = 'Bearer ' + token;
    if (data !== undefined) headers['content-type'] = 'application/json';
    const res = await worker.fetch(new Request('https://narsum.wamdah.ca' + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) }), env);
    const text = await res.text();
    let json; try { json = JSON.parse(text); } catch { json = text; }
    return { status: res.status, json };
  };
  return { call, setToken: t => { token = t; }, get token() { return token; } };
}
const project = (n = 1) => ({ project: { name: 'P' + n }, levels: [], shapes: [{ id: 's' + n, type: 'room', x: 0, y: 0, w: 4, h: 5 }] });

test('passwords are salted PBKDF2 and verify', async () => {
  const h = await hashPassword('secret-pass');
  assert.match(h, /^pbkdf2\$100000\$/);
  assert.notEqual(h, await hashPassword('secret-pass'));
  assert.equal(await checkPassword('secret-pass', h), true);
  assert.equal(await checkPassword('wrong-pass', h), false);
});

test('signup, login, recovery code reset and logout', async () => {
  const env = fakeEnv();
  const c = client(env);
  let r = await c.call('POST', '/api/auth/signup', { email: 'Eng@Example.com', password: 'short' });
  assert.equal(r.json.error, 'short');
  r = await c.call('POST', '/api/auth/signup', { email: 'Eng@Example.com', password: 'longenough1', name: 'م. سعد', profession: 'معماري', city: 'الرياض' });
  assert.equal(r.status, 200);
  assert.equal(r.json.user.email, 'eng@example.com');
  assert.match(r.json.recovery, /^[A-Z0-9]{4}(-[A-Z0-9]{4}){3}$/);
  const recovery = r.json.recovery;
  assert.equal((await c.call('POST', '/api/auth/signup', { email: 'eng@example.com', password: 'longenough1' })).status, 409);
  assert.equal((await c.call('POST', '/api/auth/login', { email: 'eng@example.com', password: 'nope-nope' })).status, 403);
  r = await c.call('POST', '/api/auth/login', { email: 'eng@example.com', password: 'longenough1' });
  c.setToken(r.json.token);
  assert.equal((await c.call('GET', '/api/me')).json.user.name, 'م. سعد');
  r = await c.call('POST', '/api/auth/recover', { email: 'eng@example.com', recovery: recovery.toLowerCase(), password: 'brandnew99' });
  assert.equal(r.status, 200);
  assert.notEqual(r.json.recovery, recovery);
  assert.equal((await c.call('GET', '/api/me')).status, 401, 'old sessions end after recovery');
  c.setToken(r.json.token);
  assert.equal((await c.call('POST', '/api/auth/recover', { email: 'eng@example.com', recovery, password: 'another99' })).status, 403, 'recovery code is single use');
  await c.call('POST', '/api/auth/logout', {});
  assert.equal((await c.call('GET', '/api/me')).status, 401);
});

test('projects are private, versioned, and expire 30 days after download unless edited', async () => {
  const env = fakeEnv();
  const a = client(env); const b = client(env);
  a.setToken((await a.call('POST', '/api/auth/signup', { email: 'a@x.co', password: 'password1' })).json.token);
  b.setToken((await b.call('POST', '/api/auth/signup', { email: 'b@x.co', password: 'password1' })).json.token);
  assert.equal((await a.call('POST', '/api/projects', { name: 'x', data: { nope: 1 } })).json.error, 'data');
  const p1 = (await a.call('POST', '/api/projects', { name: 'فيلا', data: project(1) })).json.project;
  const p2 = (await a.call('POST', '/api/projects', { name: 'مكتب', data: project(2) })).json.project;
  assert.equal((await b.call('GET', '/api/projects/' + p1.id)).status, 404, 'other users cannot read');
  assert.equal((await a.call('GET', '/api/projects/' + p1.id)).json.project.data.shapes[0].id, 's1');
  await a.call('PUT', '/api/projects/' + p1.id, { name: 'فيلا 2', data: project(3) });
  assert.equal((await a.call('GET', '/api/projects/' + p1.id + '/versions')).json.versions.length, 1);
  const d1 = (await a.call('POST', '/api/projects/' + p1.id + '/downloaded', {})).json.project;
  assert.ok(d1.expires > Date.now() + 29 * DAY);
  await a.call('POST', '/api/projects/' + p2.id + '/downloaded', {});
  env.DB.raw.prepare('UPDATE projects SET updated=downloaded+1000 WHERE id=?').run(p2.id); // edited after download
  await cleanup(env, Date.now() + 31 * DAY);
  const list = (await a.call('GET', '/api/projects')).json.projects;
  assert.deepEqual(list.map(p => p.id), [p2.id], 'downloaded & untouched project removed after 30 days; edited one kept');
  assert.equal(list[0].expires, null);
});

test('admin setup key, stats, user management and audit', async () => {
  const env = fakeEnv();
  const admin = client(env); const user = client(env);
  admin.setToken((await admin.call('POST', '/api/auth/signup', { email: 'owner@x.co', password: 'password1' })).json.token);
  const u = (await user.call('POST', '/api/auth/signup', { email: 'u@x.co', password: 'password1', city: 'جدة', profession: 'كهربائي' })).json;
  user.setToken(u.token);
  assert.equal((await admin.call('GET', '/api/admin/stats')).status, 401);
  env.DB.raw.prepare("INSERT INTO settings VALUES('setup_hash', ?)").run(await sha('the-key'));
  assert.equal((await user.call('POST', '/api/admin/setup', { key: 'wrong' })).status, 403);
  assert.equal((await admin.call('POST', '/api/admin/setup', { key: 'the-key' })).status, 200);
  assert.equal((await user.call('POST', '/api/admin/setup', { key: 'the-key' })).status, 403, 'key works once');
  await user.call('POST', '/api/event', { type: 'visit', device: 'd1', platform: 'android', browser: 'chrome' });
  await user.call('POST', '/api/event', { type: 'installed', device: 'd1', platform: 'android', browser: 'chrome' });
  await user.call('POST', '/api/event', { type: 'install_accepted', device: 'd2', platform: 'windows', browser: 'edge' });
  assert.equal((await user.call('POST', '/api/event', { type: 'drop table' })).status, 400);
  const stats = (await admin.call('GET', '/api/admin/stats')).json;
  assert.equal(stats.users.total, 2);
  assert.equal(stats.installs.confirmed, 1);
  assert.equal(stats.installs.accepted, 1);
  assert.equal(stats.devices.day, 2);
  assert.deepEqual(stats.cities, [{ city: 'جدة', n: 1 }]);
  assert.equal((await user.call('GET', '/api/admin/stats')).status, 401);
  assert.equal((await admin.call('POST', '/api/admin/users/' + u.user.id, { status: 'suspended' })).status, 200);
  assert.equal((await user.call('GET', '/api/me')).status, 401, 'suspended user is logged out');
  const reset = (await admin.call('POST', '/api/admin/users/' + u.user.id + '/reset', {})).json.password;
  assert.equal(reset.length, 10);
  const audit = (await admin.call('GET', '/api/admin/audit')).json.audit.map(a => a.action);
  assert.deepEqual(audit.sort(), ['setup-admin', 'user-reset-password', 'user-update'].sort());
  await admin.call('POST', '/api/admin/settings', { ai_user_daily: '3', retention_days: '2', bogus: 'x' });
  const settings = (await admin.call('GET', '/api/admin/settings')).json.settings;
  assert.equal(settings.ai_user_daily, '3');
  assert.equal(settings.retention_days, '7', 'retention never below 7 days');
  assert.equal(settings.setup_hash, undefined);
  assert.equal(settings.bogus, undefined);
});

const aiProgram = {
  kind: 'villa', city: 'الرياض', frontage: 20, depth: 30, storeys: 2,
  setbacks: { front: 3, rear: null, left: 2, right: 2 },
  floors: [{ label: 'الطابق الأرضي', rooms: [
    { type: 'majlis', name: 'مجلس رجال', w: 5, h: 6 }, { type: 'living', name: 'صالة', w: 6, h: 6 },
    { type: 'kitchen', name: 'مطبخ', w: 4, h: 5 }, { type: 'toilet', name: 'دورة مياه', w: 2, h: 2.5 },
    { type: 'bedroom', name: 'غرفة نوم ضيوف', w: 4, h: 4 }, { type: 'other', name: 'غرفة خادمة: ', w: 3, h: 3 }] }],
  questions: [],
};

test('ai program becomes text the local extractor reads exactly', () => {
  const program = cleanProgram(aiProgram);
  const text = programText(program);
  assert.deepEqual(extractBrief(text).data, { kind: 'villa', city: 'الرياض', frontage: 20, depth: 30, storeys: 2, bedrooms: 1 });
  assert.deepEqual(extractBriefSetbacks(text).setbacks, { front: 3, rear: null, left: 2, right: 2 });
  const rooms = extractBriefRooms(text);
  assert.deepEqual(rooms.map(r => [r.name, r.roomUse, r.w, r.h]), [
    ['مجلس رجال', '', 5, 6], ['صالة', 'living', 6, 6], ['مطبخ', 'kitchen', 4, 5], ['دورة مياه', 'toilet', 2, 2.5],
    ['غرفة نوم', 'bedroom', 4, 4], ['غرفة خادمة', '', 3, 3]]);
  assert.equal(cleanProgram({ frontage: -4, floors: [{ rooms: [{ type: 'hack', name: 'x', w: 999, h: 2 }] }] }).floors[0].rooms[0].type, 'other');
});

test('ai endpoint needs login, enforces daily limits, and reports failures', async () => {
  const env = fakeEnv(aiProgram);
  const c = client(env);
  assert.equal((await c.call('POST', '/api/ai/brief', { description: 'فيلا في الرياض' })).status, 401);
  c.setToken((await c.call('POST', '/api/auth/signup', { email: 'ai@x.co', password: 'password1' })).json.token);
  const r = await c.call('POST', '/api/ai/brief', { description: 'فيلا في الرياض على أرض 20 × 30 بطابقين' });
  assert.equal(r.status, 200);
  assert.match(r.json.texts[0], /أبعاد الأرض: 20 × 30 م/);
  assert.equal(env.AI.calls[0].input.response_format.type, 'json_schema');
  env.DB.raw.prepare("UPDATE settings SET value='1' WHERE key='ai_user_daily'").run();
  assert.equal((await c.call('POST', '/api/ai/brief', { description: 'فيلا في جدة كبيرة' })).json.error, 'ai-user-limit');
  const broken = fakeEnv(new Error('model down'));
  const d = client(broken);
  d.setToken((await d.call('POST', '/api/auth/signup', { email: 'b@x.co', password: 'password1' })).json.token);
  assert.equal((await d.call('POST', '/api/ai/brief', { description: 'فيلا في الرياض' })).json.error, 'ai-failed');
});

test('pages are served through assets with security headers', async () => {
  const env = fakeEnv();
  const res = await worker.fetch(new Request('https://narsum.wamdah.ca/admin'), env);
  assert.equal(await res.text(), 'asset:/admin.html');
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(await (await worker.fetch(new Request('https://narsum.wamdah.ca/'), env)).text(), 'asset:/index.html');
});

test('Arabic number–noun agreement', async () => {
  const { days, devices, spaces } = await import('../arabic.js');
  assert.deepEqual([1, 2, 3, 10, 11, 30, 99, 100, 103, 111].map(days), ['يوم واحد', 'يومان', '3 أيام', '10 أيام', '11 يوماً', '30 يوماً', '99 يوماً', '100 يوم', '103 أيام', '111 يوماً']);
  assert.equal(devices(3), '3 أجهزة');
  assert.equal(spaces(12), '12 فراغاً');
});
