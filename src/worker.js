// Hayyanarsum API on Cloudflare Workers (free plan): accounts, cloud projects with
// post-download retention, usage events, admin dashboard API and free ai via Workers AI.
import { runBrief, programText } from './ai.js';

const DAY = 86400000;
const MAX_PROJECT = 1_900_000; // D1 keeps a value under 2 MB
const SEC = {
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'x-frame-options': 'DENY',
};
const EVENT_TYPES = /^(visit|launch_standalone|install_prompt|install_accepted|install_dismissed|installed|signup|login|project_create|project_open|ai_brief|ai_edit|ai_fail|error|export_[a-z0-9]{1,12}|import_[a-z0-9]{1,12}|tool_[a-z0-9]{1,12})$/;

class HttpError extends Error { constructor(code, status = 400) { super(code); this.status = status; } }
const bad = (code, status = 400) => { throw new HttpError(code, status); };
const json = (data, status = 200, extra = {}) => new Response(JSON.stringify(data), {
  status, headers: { ...SEC, 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...extra },
});

const enc = new TextEncoder();
const b64 = buf => btoa(String.fromCharCode(...new Uint8Array(buf)));
const unb64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const rnd = (n = 24) => { const a = crypto.getRandomValues(new Uint8Array(n)); return [...a].map(x => x.toString(36).padStart(2, '0')).join('').slice(0, n * 1.5); };
export async function sha(s) { return [...new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)))].map(x => x.toString(16).padStart(2, '0')).join(''); }

export async function hashPassword(password, saltB64) {
  const salt = saltB64 ? unb64(saltB64) : crypto.getRandomValues(new Uint8Array(16));
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 100000 }, key, 256);
  return `pbkdf2$100000$${b64(salt)}$${b64(bits)}`;
}
export async function checkPassword(password, stored) {
  const [, , salt] = String(stored || '').split('$');
  if (!salt) return false;
  const again = await hashPassword(password, salt);
  if (again.length !== stored.length) return false;
  let diff = 0;
  for (let i = 0; i < again.length; i++) diff |= again.charCodeAt(i) ^ stored.charCodeAt(i);
  return diff === 0;
}
export const recoveryCode = () => {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const a = crypto.getRandomValues(new Uint8Array(16));
  const s = [...a].map(x => alphabet[x % alphabet.length]).join('');
  return s.match(/.{4}/g).join('-');
};
const normCode = c => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '');

function db(env) {
  const d = env.DB;
  return {
    one: (sql, ...p) => d.prepare(sql).bind(...p).first(),
    all: async (sql, ...p) => (await d.prepare(sql).bind(...p).all()).results,
    run: (sql, ...p) => d.prepare(sql).bind(...p).run(),
    batch: list => d.batch(list.map(([sql, ...p]) => d.prepare(sql).bind(...p))),
  };
}
async function setting(d, key, fallback) {
  const row = await d.one('SELECT value FROM settings WHERE key=?', key);
  return row ? row.value : fallback;
}
async function limit(d, key, max, windowMs) {
  const now = Date.now();
  const row = await d.one('SELECT n, reset FROM hits WHERE key=?', key);
  if (!row || row.reset < now) { await d.run('INSERT OR REPLACE INTO hits VALUES(?,1,?)', key, now + windowMs); return; }
  if (row.n >= max) bad('rate', 429);
  await d.run('UPDATE hits SET n=n+1 WHERE key=?', key);
}
async function body(req, max = 2_200_000) {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > max) bad('too-large', 413);
  const text = await req.text();
  if (text.length > max) bad('too-large', 413);
  try { return text ? JSON.parse(text) : {}; } catch { bad('json'); }
}
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const emailOk = e => /^[^\s@]{1,64}@[^\s@]{1,190}\.[^\s@]{2,}$/.test(e);
const publicUser = u => u && ({ id: u.id, email: u.email, name: u.name, profession: u.profession, city: u.city, country: u.country, office: u.office, role: u.role, created: u.created });

async function newSession(d, userId) {
  const token = rnd(32);
  await d.run('INSERT INTO sessions VALUES(?,?,?)', await sha(token), userId, Date.now() + 60 * DAY);
  return token;
}
async function currentUser(req, d) {
  const auth = req.headers.get('authorization') || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';
  if (!token) return null;
  const row = await d.one('SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires>?', await sha(token), Date.now());
  if (!row || row.status !== 'active') return null;
  if (Date.now() - row.last_seen > 3600000) await d.run('UPDATE users SET last_seen=? WHERE id=?', Date.now(), row.id);
  return { ...row, token };
}
const need = user => user || bad('auth', 401);

function expiresAt(p, days) {
  return p.downloaded && p.updated <= p.downloaded ? p.downloaded + days * DAY : null;
}
const meta = (p, days) => ({ id: p.id, name: p.name, size: p.size, created: p.created, updated: p.updated, downloaded: p.downloaded, expires: expiresAt(p, days) });

async function auth(req, d, op, ip) {
  const b = req.method === 'POST' ? await body(req, 20000) : {};
  if (op === 'signup') {
    await limit(d, 'signup:' + ip, 10, 3600000);
    if (await setting(d, 'signups_open', '1') !== '1') bad('closed', 403);
    const email = str(b.email, 200).toLowerCase();
    const password = String(b.password || '');
    if (!emailOk(email)) bad('email');
    if (password.length < 8 || password.length > 200) bad('short');
    if (await d.one('SELECT 1 x FROM users WHERE email=?', email)) bad('exists', 409);
    const id = rnd(16);
    const code = recoveryCode();
    const now = Date.now();
    await d.run('INSERT INTO users(id,email,name,profession,city,country,office,pass,recovery,role,status,created,last_seen) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
      id, email, str(b.name, 80), str(b.profession, 60), str(b.city, 60), str(b.country, 60), str(b.office, 100),
      await hashPassword(password), await sha(normCode(code)), 'user', 'active', now, now);
    const user = await d.one('SELECT * FROM users WHERE id=?', id);
    return json({ token: await newSession(d, id), user: publicUser(user), recovery: code });
  }
  if (op === 'login') {
    await limit(d, 'login:' + ip, 20, 900000);
    const user = await d.one('SELECT * FROM users WHERE email=?', str(b.email, 200).toLowerCase());
    if (!user || !await checkPassword(String(b.password || ''), user.pass)) bad('login', 403);
    if (user.status !== 'active') bad('suspended', 403);
    return json({ token: await newSession(d, user.id), user: publicUser(user) });
  }
  if (op === 'recover') {
    await limit(d, 'recover:' + ip, 8, 3600000);
    const user = await d.one('SELECT * FROM users WHERE email=?', str(b.email, 200).toLowerCase());
    const password = String(b.password || '');
    if (password.length < 8 || password.length > 200) bad('short');
    if (!user || user.recovery !== await sha(normCode(b.recovery))) bad('recovery', 403);
    const code = recoveryCode();
    await d.batch([
      ['UPDATE users SET pass=?, recovery=? WHERE id=?', await hashPassword(password), await sha(normCode(code)), user.id],
      ['DELETE FROM sessions WHERE user_id=?', user.id],
    ]);
    return json({ token: await newSession(d, user.id), user: publicUser(user), recovery: code });
  }
  if (op === 'logout') {
    const user = await currentUser(req, d);
    if (user) await d.run('DELETE FROM sessions WHERE token_hash=?', await sha(user.token));
    return json({ ok: 1 });
  }
  bad('not-found', 404);
}

async function me(req, d, rest) {
  const user = need(await currentUser(req, d));
  if (req.method === 'GET' && !rest) {
    const days = Number(await setting(d, 'retention_days', '30'));
    const used = await d.one('SELECT COUNT(*) n, COALESCE(SUM(size),0) bytes FROM projects WHERE user_id=?', user.id);
    return json({ user: publicUser(user), retention_days: days, projects: used.n, bytes: used.bytes });
  }
  if (req.method === 'POST' && !rest) {
    const b = await body(req, 20000);
    await d.run('UPDATE users SET name=?, profession=?, city=?, country=?, office=? WHERE id=?',
      str(b.name, 80), str(b.profession, 60), str(b.city, 60), str(b.country, 60), str(b.office, 100), user.id);
    return json({ user: publicUser(await d.one('SELECT * FROM users WHERE id=?', user.id)) });
  }
  if (req.method === 'POST' && rest === 'password') {
    const b = await body(req, 20000);
    if (!await checkPassword(String(b.old || ''), user.pass)) bad('login', 403);
    const password = String(b.password || '');
    if (password.length < 8 || password.length > 200) bad('short');
    await d.batch([['UPDATE users SET pass=? WHERE id=?', await hashPassword(password), user.id],
      ['DELETE FROM sessions WHERE user_id=? AND token_hash<>?', user.id, await sha(user.token)]]);
    return json({ ok: 1 });
  }
  if (req.method === 'GET' && rest === 'export') {
    const projects = await d.all('SELECT id,name,created,updated,data FROM projects WHERE user_id=?', user.id);
    return json({ user: publicUser(user), projects: projects.map(p => ({ ...p, data: JSON.parse(p.data) })) }, 200,
      { 'content-disposition': 'attachment; filename="hayyanarsum-my-data.json"' });
  }
  if (req.method === 'DELETE' && !rest) {
    const b = await body(req, 20000);
    if (!await checkPassword(String(b.password || ''), user.pass)) bad('login', 403);
    await deleteUser(d, user.id);
    return json({ ok: 1 });
  }
  bad('not-found', 404);
}

async function deleteUser(d, id) {
  await d.batch([
    ['DELETE FROM versions WHERE project_id IN (SELECT id FROM projects WHERE user_id=?)', id],
    ['DELETE FROM projects WHERE user_id=?', id],
    ['DELETE FROM sessions WHERE user_id=?', id],
    ["UPDATE events SET user_id='' WHERE user_id=?", id],
    ['DELETE FROM users WHERE id=?', id],
  ]);
}

function projectPayload(b) {
  const name = str(b.name, 120) || 'مشروع بلا اسم';
  if (!b.data || typeof b.data !== 'object' || !Array.isArray(b.data.shapes)) bad('data');
  const data = JSON.stringify(b.data);
  if (data.length > MAX_PROJECT) bad('too-large', 413);
  return { name, data };
}

async function projects(req, d, rest) {
  const user = need(await currentUser(req, d));
  const days = Number(await setting(d, 'retention_days', '30'));
  const [id, sub, saved] = rest ? rest.split('/') : [];
  const now = Date.now();
  if (!id && req.method === 'GET') {
    const list = await d.all('SELECT id,name,size,created,updated,downloaded FROM projects WHERE user_id=? ORDER BY updated DESC', user.id);
    return json({ projects: list.map(p => meta(p, days)), retention_days: days });
  }
  if (!id && req.method === 'POST') {
    const max = Number(await setting(d, 'max_projects', '50'));
    const count = await d.one('SELECT COUNT(*) n FROM projects WHERE user_id=?', user.id);
    if (count.n >= max) bad('max-projects', 403);
    const { name, data } = projectPayload(await body(req));
    const pid = rnd(12);
    await d.run('INSERT INTO projects VALUES(?,?,?,?,?,?,?,0)', pid, user.id, name, data, data.length, now, now);
    return json({ project: meta({ id: pid, name, size: data.length, created: now, updated: now, downloaded: 0 }, days) });
  }
  const p = await d.one('SELECT * FROM projects WHERE id=? AND user_id=?', id, user.id);
  if (!p) bad('not-found', 404);
  if (!sub && req.method === 'GET') return json({ project: { ...meta(p, days), data: JSON.parse(p.data) } });
  if (!sub && req.method === 'PUT') {
    const { name, data } = projectPayload(await body(req));
    const statements = [['UPDATE projects SET name=?, data=?, size=?, updated=? WHERE id=?', name, data, data.length, now, id]];
    const last = await d.one('SELECT MAX(saved) t FROM versions WHERE project_id=?', id);
    if (p.data !== data && (!last?.t || now - last.t > 600000)) {
      statements.push(['INSERT OR REPLACE INTO versions VALUES(?,?,?)', id, now, p.data]);
      statements.push(['DELETE FROM versions WHERE project_id=? AND saved NOT IN (SELECT saved FROM versions WHERE project_id=? ORDER BY saved DESC LIMIT 5)', id, id]);
    }
    await d.batch(statements);
    return json({ project: meta({ ...p, name, size: data.length, updated: now }, days) });
  }
  if (!sub && req.method === 'DELETE') {
    await d.batch([['DELETE FROM versions WHERE project_id=?', id], ['DELETE FROM projects WHERE id=?', id]]);
    return json({ ok: 1 });
  }
  if (sub === 'downloaded' && req.method === 'POST') {
    await d.run('UPDATE projects SET downloaded=? WHERE id=?', Math.max(now, p.updated), id);
    return json({ project: meta({ ...p, downloaded: Math.max(now, p.updated) }, days) });
  }
  if (sub === 'versions' && req.method === 'GET' && !saved) {
    return json({ versions: (await d.all('SELECT saved, LENGTH(data) size FROM versions WHERE project_id=? ORDER BY saved DESC', id)) });
  }
  if (sub === 'versions' && req.method === 'GET') {
    const v = await d.one('SELECT data FROM versions WHERE project_id=? AND saved=?', id, Number(saved));
    if (!v) bad('not-found', 404);
    return json({ data: JSON.parse(v.data) });
  }
  bad('not-found', 404);
}

async function event(req, d, user) {
  const b = await body(req, 8000);
  const type = str(b.type, 40);
  if (!EVENT_TYPES.test(type)) bad('type');
  const ip = req.headers.get('cf-connecting-ip') || '';
  await limit(d, 'ev:' + ip, 300, 3600000);
  const now = Date.now();
  const country = str(req.cf?.country, 4);
  await d.run('INSERT INTO events VALUES(?,?,?,?,?,?,?,?)', new Date(now).toISOString().slice(0, 10), now, type,
    str(b.device, 40), user?.id || '', str(b.platform, 20), str(b.browser, 20), (country ? country + '|' : '') + str(b.detail, 400));
  return json({ ok: 1 });
}

async function ai(req, d, env, user, op) {
  need(user);
  if (await setting(d, 'ai_enabled', '1') !== '1') bad('ai-off', 503);
  if (!env.AI) bad('ai-off', 503);
  const b = await body(req, 30000);
  const day = new Date().toISOString().slice(0, 10);
  const userMax = Number(await setting(d, 'ai_user_daily', '10'));
  const globalMax = Number(await setting(d, 'ai_global_daily', '60'));
  const used = await d.one("SELECT COUNT(*) n FROM events WHERE day=? AND type IN ('ai_brief','ai_edit') AND user_id=?", day, user.id);
  if (user.role !== 'admin' && used.n >= userMax) bad('ai-user-limit', 429);
  const all = await d.one("SELECT COUNT(*) n FROM events WHERE day=? AND type IN ('ai_brief','ai_edit')", day);
  if (all.n >= globalMax) bad('ai-global-limit', 429);
  const description = str(b.description, 6000);
  const instruction = str(b.instruction, 1500);
  if (op === 'brief' && description.length < 8) bad('short');
  if (op === 'edit' && (!instruction || !b.program)) bad('short');
  const type = op === 'edit' ? 'ai_edit' : 'ai_brief';
  await d.run('INSERT INTO events VALUES(?,?,?,?,?,?,?,?)', day, Date.now(), type, '', user.id, '', '', '');
  try {
    const program = await runBrief(env.AI, op === 'edit' ? { program: b.program, instruction } : { description });
    return json({ program, texts: program.floors.length ? program.floors.map((_, i) => programText(program, i)) : [programText(program)] });
  } catch (error) {
    await d.run('INSERT INTO events VALUES(?,?,?,?,?,?,?,?)', day, Date.now(), 'ai_fail', '', user.id, '', '', str(String(error?.message), 300));
    bad('ai-failed', 502);
  }
}

async function adminApi(req, d, env, user, op) {
  if (op === 'setup' && req.method === 'POST') {
    need(user);
    const b = await body(req, 2000);
    const hash = await setting(d, 'setup_hash', '');
    if (!hash || hash !== await sha(String(b.key || ''))) bad('setup', 403);
    await d.batch([["UPDATE users SET role='admin' WHERE id=?", user.id], ["DELETE FROM settings WHERE key='setup_hash'"],
      ['INSERT INTO audit VALUES(?,?,?,?,?)', Date.now(), user.id, 'setup-admin', user.id, user.email]]);
    return json({ ok: 1 });
  }
  if (!user || user.role !== 'admin') bad('auth', 401);
  const now = Date.now();
  const log = (action, target = '', detail = '') => d.run('INSERT INTO audit VALUES(?,?,?,?,?)', now, user.id, action, target, detail);
  const [section, id, sub] = op.split('/');
  if (section === 'stats') {
    const today = new Date(now).toISOString().slice(0, 10);
    const since = d0 => new Date(now - d0 * DAY).toISOString().slice(0, 10);
    const n = async (sql, ...p) => (await d.one(sql, ...p))?.n ?? 0;
    const users = {
      total: await n('SELECT COUNT(*) n FROM users'),
      today: await n('SELECT COUNT(*) n FROM users WHERE created>?', now - DAY),
      week: await n('SELECT COUNT(*) n FROM users WHERE created>?', now - 7 * DAY),
      month: await n('SELECT COUNT(*) n FROM users WHERE created>?', now - 30 * DAY),
      active_day: await n('SELECT COUNT(*) n FROM users WHERE last_seen>?', now - DAY),
      active_month: await n('SELECT COUNT(*) n FROM users WHERE last_seen>?', now - 30 * DAY),
      suspended: await n("SELECT COUNT(*) n FROM users WHERE status<>'active'"),
      offices: await n("SELECT COUNT(DISTINCT office) n FROM users WHERE office<>''"),
    };
    const devices = {
      day: await n("SELECT COUNT(DISTINCT device) n FROM events WHERE day=? AND device<>''", today),
      month: await n("SELECT COUNT(DISTINCT device) n FROM events WHERE day>=? AND device<>''", since(30)),
      all: await n("SELECT COUNT(DISTINCT device) n FROM events WHERE device<>''"),
    };
    const installs = {
      confirmed: await n("SELECT COUNT(DISTINCT device) n FROM events WHERE type='installed'"),
      accepted: await n("SELECT COUNT(DISTINCT device) n FROM events WHERE type='install_accepted'"),
      prompted: await n("SELECT COUNT(DISTINCT device) n FROM events WHERE type='install_prompt'"),
      standalone_users: await n("SELECT COUNT(DISTINCT device) n FROM events WHERE type='launch_standalone'"),
      standalone_month: await n("SELECT COUNT(DISTINCT device) n FROM events WHERE type='launch_standalone' AND day>=?", since(30)),
      by_platform: await d.all("SELECT platform, COUNT(DISTINCT device) n FROM events WHERE type IN ('installed','launch_standalone') GROUP BY platform ORDER BY n DESC"),
    };
    const projectsStats = {
      total: await n('SELECT COUNT(*) n FROM projects'),
      month: await n('SELECT COUNT(*) n FROM projects WHERE created>?', now - 30 * DAY),
      bytes: await n('SELECT COALESCE(SUM(size),0) n FROM projects'),
      downloaded: await n('SELECT COUNT(*) n FROM projects WHERE downloaded>0'),
    };
    const aiStats = {
      today: await n("SELECT COUNT(*) n FROM events WHERE day=? AND type IN ('ai_brief','ai_edit')", today),
      month: await n("SELECT COUNT(*) n FROM events WHERE day>=? AND type IN ('ai_brief','ai_edit')", since(30)),
      failed_month: await n("SELECT COUNT(*) n FROM events WHERE day>=? AND type='ai_fail'", since(30)),
      global_daily: Number(await setting(d, 'ai_global_daily', '60')),
    };
    const series = await d.all(`SELECT day, COUNT(DISTINCT CASE WHEN device<>'' THEN device END) visitors,
      SUM(type='signup') signups, SUM(type IN ('ai_brief','ai_edit')) ai, SUM(type='installed') installs
      FROM events WHERE day>=? GROUP BY day ORDER BY day`, since(30));
    const exports = await d.all("SELECT type, COUNT(*) n FROM events WHERE day>=? AND (type LIKE 'export_%' OR type LIKE 'import_%') GROUP BY type ORDER BY n DESC", since(30));
    const tools = await d.all("SELECT type, COUNT(*) n FROM events WHERE day>=? AND type LIKE 'tool_%' GROUP BY type ORDER BY n DESC LIMIT 10", since(30));
    const browsers = await d.all("SELECT browser, COUNT(DISTINCT device) n FROM events WHERE day>=? AND device<>'' GROUP BY browser ORDER BY n DESC", since(30));
    const platforms = await d.all("SELECT platform, COUNT(DISTINCT device) n FROM events WHERE day>=? AND device<>'' GROUP BY platform ORDER BY n DESC", since(30));
    const countries = await d.all("SELECT substr(detail,1,instr(detail,'|')-1) country, COUNT(DISTINCT device) n FROM events WHERE day>=? AND type='visit' AND instr(detail,'|')>0 GROUP BY country ORDER BY n DESC LIMIT 12", since(30));
    const cities = await d.all("SELECT city, COUNT(*) n FROM users WHERE city<>'' GROUP BY city ORDER BY n DESC LIMIT 12");
    const professions = await d.all("SELECT profession, COUNT(*) n FROM users WHERE profession<>'' GROUP BY profession ORDER BY n DESC LIMIT 12");
    const errors = await n("SELECT COUNT(*) n FROM events WHERE day>=? AND type='error'", since(7));
    return json({ users, devices, installs, projects: projectsStats, ai: aiStats, series, exports, tools, browsers, platforms, countries, cities, professions, errors });
  }
  if (section === 'users' && !id) {
    const url = new URL(req.url);
    const q = '%' + str(url.searchParams.get('q'), 100) + '%';
    const page = Math.max(0, Number(url.searchParams.get('page')) || 0);
    const list = await d.all(`SELECT u.id,u.email,u.name,u.profession,u.city,u.country,u.office,u.role,u.status,u.created,u.last_seen,
      (SELECT COUNT(*) FROM projects p WHERE p.user_id=u.id) projects FROM users u
      WHERE u.email LIKE ? OR u.name LIKE ? OR u.office LIKE ? ORDER BY u.created DESC LIMIT 50 OFFSET ?`, q, q, q, page * 50);
    return json({ users: list });
  }
  if (section === 'users' && id && req.method === 'GET') {
    const target = await d.one('SELECT * FROM users WHERE id=?', id);
    if (!target) bad('not-found', 404);
    const list = await d.all('SELECT id,name,size,created,updated,downloaded FROM projects WHERE user_id=? ORDER BY updated DESC', id);
    const days = Number(await setting(d, 'retention_days', '30'));
    return json({ user: { ...publicUser(target), status: target.status, last_seen: target.last_seen }, projects: list.map(p => meta(p, days)) });
  }
  if (section === 'users' && id && req.method === 'POST' && !sub) {
    const b = await body(req, 2000);
    const target = await d.one('SELECT * FROM users WHERE id=?', id);
    if (!target) bad('not-found', 404);
    if (id === user.id && (b.role === 'user' || b.status === 'suspended')) bad('self');
    const status = ['active', 'suspended'].includes(b.status) ? b.status : target.status;
    const role = ['user', 'admin'].includes(b.role) ? b.role : target.role;
    const statements = [['UPDATE users SET status=?, role=? WHERE id=?', status, role, id]];
    if (status !== 'active') statements.push(['DELETE FROM sessions WHERE user_id=?', id]);
    await d.batch(statements);
    await log('user-update', id, `status=${status};role=${role}`);
    return json({ ok: 1 });
  }
  if (section === 'users' && id && sub === 'reset' && req.method === 'POST') {
    const temp = recoveryCode().replace(/-/g, '').slice(0, 10);
    await d.batch([['UPDATE users SET pass=? WHERE id=?', await hashPassword(temp), id], ['DELETE FROM sessions WHERE user_id=?', id]]);
    await log('user-reset-password', id);
    return json({ password: temp });
  }
  if (section === 'users' && id && req.method === 'DELETE') {
    if (id === user.id) bad('self');
    await deleteUser(d, id);
    await log('user-delete', id);
    return json({ ok: 1 });
  }
  if (section === 'audit') return json({ audit: await d.all('SELECT a.*, u.email FROM audit a LEFT JOIN users u ON u.id=a.admin_id ORDER BY at DESC LIMIT 200') });
  if (section === 'errors') return json({ errors: await d.all("SELECT at, platform, browser, detail FROM events WHERE type IN ('error','ai_fail') ORDER BY at DESC LIMIT 200") });
  if (section === 'settings' && req.method === 'GET') {
    return json({ settings: Object.fromEntries((await d.all("SELECT key, value FROM settings WHERE key<>'setup_hash'")).map(r => [r.key, r.value])) });
  }
  if (section === 'settings' && req.method === 'POST') {
    const b = await body(req, 20000);
    const allowed = { announcement: v => str(v, 500), ai_enabled: v => (v === '1' ? '1' : '0'), signups_open: v => (v === '1' ? '1' : '0'),
      ai_user_daily: v => String(Math.max(0, Math.min(1000, parseInt(v, 10) || 0))), ai_global_daily: v => String(Math.max(0, Math.min(5000, parseInt(v, 10) || 0))),
      retention_days: v => String(Math.max(7, Math.min(365, parseInt(v, 10) || 30))), max_projects: v => String(Math.max(1, Math.min(1000, parseInt(v, 10) || 50))) };
    const changes = Object.entries(b).filter(([k]) => Object.hasOwn(allowed, k)).map(([k, v]) => [k, allowed[k](String(v ?? ''))]);
    if (changes.length) await d.batch(changes.map(([k, v]) => ['INSERT OR REPLACE INTO settings VALUES(?,?)', k, v]));
    await log('settings', '', changes.map(([k, v]) => k + '=' + v).join(';').slice(0, 400));
    return json({ ok: 1 });
  }
  bad('not-found', 404);
}

export async function cleanup(env, now = Date.now()) {
  const d = db(env);
  const days = Number(await setting(d, 'retention_days', '30'));
  const cutoff = now - days * DAY;
  await d.batch([
    ['DELETE FROM versions WHERE project_id IN (SELECT id FROM projects WHERE downloaded>0 AND updated<=downloaded AND downloaded<?)', cutoff],
    ['DELETE FROM projects WHERE downloaded>0 AND updated<=downloaded AND downloaded<?', cutoff],
    ['DELETE FROM sessions WHERE expires<?', now],
    ['DELETE FROM hits WHERE reset<?', now],
    ['DELETE FROM events WHERE at<?', now - 400 * DAY],
  ]);
}

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const p = url.pathname;
    if (!p.startsWith('/api/')) {
      const page = p === '/' ? '/index.html' : p === '/admin' || p === '/admin/' ? '/admin.html' : null;
      if (!page) return env.ASSETS.fetch(req);
      const res = await env.ASSETS.fetch(new Request(new URL(page, url), req));
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(SEC)) out.headers.set(k, v);
      out.headers.set('cache-control', 'no-cache');
      return out;
    }
    const d = db(env);
    const ip = req.headers.get('cf-connecting-ip') || '';
    try {
      if (p === '/api/config') {
        return json({ announcement: await setting(d, 'announcement', ''), ai: await setting(d, 'ai_enabled', '1') === '1' && Boolean(env.AI),
          signups: await setting(d, 'signups_open', '1') === '1', retention_days: Number(await setting(d, 'retention_days', '30')) });
      }
      if (p.startsWith('/api/auth/')) return await auth(req, d, p.slice(10), ip);
      if (p === '/api/me' || p.startsWith('/api/me/')) return await me(req, d, p.slice(8).replace(/^\//, ''));
      if (p === '/api/projects' || p.startsWith('/api/projects/')) return await projects(req, d, p.slice(14).replace(/^\//, ''));
      const user = await currentUser(req, d);
      if (p === '/api/event' && req.method === 'POST') return await event(req, d, user);
      if (p.startsWith('/api/ai/') && req.method === 'POST') return await ai(req, d, env, user, p.slice(8));
      if (p.startsWith('/api/admin/')) return await adminApi(req, d, env, user, p.slice(11));
      bad('not-found', 404);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      console.error(error);
      return json({ error: 'server' }, 500);
    }
  },
  async scheduled(_event, env) { await cleanup(env); },
};
