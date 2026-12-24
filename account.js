// Accounts, cloud projects (autosave + 30-day retention after download), usage events,
// announcement banner and the free ai panel for "صمّم من وصفك".
import { platformOf } from './install.js';
import { days as dayCount, spaces } from './arabic.js';

const $ = id => document.getElementById(id);
const TOKEN = 'hayyanarsum-token';
const OPEN = 'hayyanarsum-cloud-project';
const DEVICE = 'hayyanarsum-device';
const store = {
  get: k => { try { return localStorage.getItem(k); } catch { return null; } },
  set: (k, v) => { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch { /* blocked */ } },
};
const api = location.protocol === 'file:' ? null : '';

export const MESSAGES = {
  short: 'كلمة المرور قصيرة: 8 أحرف على الأقل.',
  email: 'البريد الإلكتروني غير صحيح.',
  exists: 'يوجد حساب بهذا البريد. سجّل الدخول بدلاً من ذلك.',
  login: 'البريد أو كلمة المرور غير صحيحة.',
  suspended: 'هذا الحساب موقوف. تواصل مع إدارة التطبيق.',
  recovery: 'رمز الاستعادة أو البريد غير صحيح.',
  rate: 'محاولات كثيرة. انتظر قليلاً ثم أعد المحاولة.',
  closed: 'التسجيل مغلق حالياً.',
  'too-large': 'المشروع أكبر من الحد المسموح للحفظ في السحابة. نزّله إلى جهازك.',
  'max-projects': 'وصلت إلى الحد الأقصى لعدد المشاريع. احذف مشروعاً قديماً أو نزّله.',
  'ai-off': 'خدمة ai متوقفة حالياً. يمكنك استخدام الاستخراج المحلي.',
  'ai-user-limit': 'استهلكت حصتك اليومية من ai. تتجدد غداً، ويبقى الاستخراج المحلي متاحاً.',
  'ai-global-limit': 'وصلت خدمة ai المجانية إلى حدها اليومي. جرّب غداً، ويبقى الاستخراج المحلي متاحاً.',
  'ai-failed': 'تعذّر على ai فهم الوصف هذه المرة. أعد صياغته أو استخدم الاستخراج المحلي.',
  auth: 'سجّل الدخول أولاً.',
  network: 'تعذّر الاتصال بالخادم. تحقق من الإنترنت.',
};
const message = code => MESSAGES[code] || 'حدث خطأ غير متوقع.';

export function deviceInfo(nav = navigator) {
  const ua = nav.userAgent || '';
  const browser = /Edg\//.test(ua) ? 'edge' : /SamsungBrowser/.test(ua) ? 'samsung' : /OPR\//.test(ua) ? 'opera'
    : /Firefox\//.test(ua) ? 'firefox' : /CriOS|Chrome\//.test(ua) ? 'chrome' : /Safari\//.test(ua) ? 'safari' : 'other';
  return { platform: platformOf(ua, nav.maxTouchPoints), browser };
}

let token = store.get(TOKEN);
let me = null;
let config = { ai: false, retention_days: 30 };

async function call(method, path, data) {
  if (api === null) throw new Error('network');
  const headers = {};
  if (token) headers.authorization = 'Bearer ' + token;
  if (data !== undefined) headers['content-type'] = 'application/json';
  let res;
  try { res = await fetch('/api/' + path, { method, headers, body: data === undefined ? undefined : JSON.stringify(data) }); } catch { throw new Error('network'); }
  const json = await res.json().catch(() => ({}));
  if (res.status === 401 && token && path !== 'auth/login') { setToken(null); me = null; renderAccount(); }
  if (!res.ok) throw new Error(json.error || 'server');
  return json;
}
function setToken(value) { token = value; store.set(TOKEN, value); }

// ---- usage events ----
const device = store.get(DEVICE) || (() => { const id = crypto.randomUUID?.() || String(Math.random()).slice(2); store.set(DEVICE, id); return id; })();
const info = deviceInfo();
export function track(type, detail = '') {
  if (api === null) return;
  const payload = JSON.stringify({ type, device, ...info, detail: String(detail).slice(0, 380) });
  try {
    fetch('/api/event', { method: 'POST', keepalive: true, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: payload }).catch(() => {});
  } catch { /* offline */ }
}
function trackOncePerDay(type) {
  const key = 'hayyanarsum-ev-' + type;
  const today = new Date().toISOString().slice(0, 10);
  if (store.get(key) === today) return;
  store.set(key, today);
  track(type);
}
window.addEventListener('error', e => track('error', `${e.message} @ ${(e.filename || '').split('/').pop()}:${e.lineno}`));
window.addEventListener('unhandledrejection', e => track('error', 'promise: ' + String(e.reason?.message || e.reason).slice(0, 300)));

// ---- account UI ----
function renderAccount() {
  const btn = $('accountBtn');
  if (!btn) return;
  btn.textContent = me ? (me.name || me.email.split('@')[0]) : 'دخول';
  btn.title = me ? me.email : 'تسجيل الدخول أو إنشاء حساب';
  $('accountPanel').hidden = !me;
  $('guestPanel').hidden = Boolean(me);
  $('adminLink').hidden = me?.role !== 'admin';
  if (me) {
    const f = $('profileForm');
    for (const k of ['name', 'profession', 'city', 'office']) f.elements[k].value = me[k] || '';
    $('accountEmail').textContent = me.email;
  }
  renderCloudState();
  loadProjects();
}

function showAuth(tab = 'login') {
  const dialog = $('authDialog');
  dialog.querySelectorAll('[data-auth-tab]').forEach(b => b.classList.toggle('active', b.dataset.authTab === tab));
  dialog.querySelectorAll('[data-auth-form]').forEach(f => { f.hidden = f.dataset.authForm !== tab; });
  $('authError').textContent = '';
  if (!dialog.open) dialog.showModal();
}

function showRecovery(code) {
  $('recoveryCode').textContent = code;
  $('recoveryDialog').showModal();
}

async function submitAuth(form) {
  const kind = form.dataset.authForm;
  const data = Object.fromEntries(new FormData(form));
  $('authError').textContent = '';
  form.querySelector('button[type=submit]').disabled = true;
  try {
    const out = await call('POST', 'auth/' + (kind === 'recover' ? 'recover' : kind), data);
    setToken(out.token);
    me = out.user;
    $('authDialog').close();
    form.reset();
    track(kind === 'signup' ? 'signup' : 'login');
    renderAccount();
    if (out.recovery) showRecovery(out.recovery);
    if (!openProjectId() && window.hayyanarsum?.getProject().shapes.length) offerUpload();
  } catch (error) {
    $('authError').textContent = message(error.message);
  } finally {
    form.querySelector('button[type=submit]').disabled = false;
  }
}

// ---- cloud projects ----
let projects = [];
let saving = false;
let pending = false;
let lastSaved = '';
let saveTimer = 0;
const openProjectId = () => store.get(OPEN);
const fmtDate = t => new Date(t).toLocaleDateString('ar-SA-u-nu-latn', { year: 'numeric', month: 'short', day: 'numeric' });
const fmtSize = b => (b > 1e6 ? (b / 1e6).toFixed(1) + ' م.ب' : Math.max(1, Math.round(b / 1000)) + ' ك.ب');
const daysLeft = t => Math.max(0, Math.ceil((t - Date.now()) / 86400000));

export function retentionLabel(p, now = Date.now()) {
  if (!p.downloaded || p.updated > p.downloaded) return 'محفوظ عندنا حتى تنزّله إلى جهازك';
  const days = Math.max(0, Math.ceil((p.expires - now) / 86400000));
  if (days === 0) return 'نُزّل إلى جهازك · يُحذف من عندنا اليوم';
  if (days === 1) return 'نُزّل إلى جهازك · يُحذف من عندنا غداً';
  if (days === 2) return 'نُزّل إلى جهازك · يُحذف من عندنا بعد يومين';
  return `نُزّل إلى جهازك · يُحذف من عندنا بعد ${dayCount(days)}`;
}

function renderCloudState(text) {
  const el = $('cloudState');
  if (!el) return;
  if (text) { el.textContent = text; return; }
  if (!me) { el.textContent = 'محفوظ على هذا الجهاز فقط'; return; }
  const p = projects.find(x => x.id === openProjectId());
  el.textContent = p ? 'السحابة: ' + p.name + (pending ? ' · جارٍ الحفظ…' : ' · محفوظ') : 'غير محفوظ في السحابة · افتح «مشاريعي»';
}

async function loadProjects() {
  if (!me) { projects = []; renderProjects(); return; }
  try {
    const out = await call('GET', 'projects');
    projects = out.projects;
    config.retention_days = out.retention_days;
  } catch { /* offline */ }
  renderProjects();
  renderCloudState();
}

function renderProjects() {
  const list = $('projectList');
  if (!list) return;
  const open = openProjectId();
  $('retentionNote').textContent = `يبقى مشروعك محفوظاً عندنا ما دمت تعمل عليه. بعد أن تنزّله إلى جهازك يُحذف من عندنا بعد ${dayCount(config.retention_days)}، إلا إذا عدّلته بعد التنزيل.`;
  if (!me) { list.innerHTML = ''; return; }
  if (!projects.length) { list.innerHTML = '<p class="muted">لا توجد مشاريع في السحابة بعد. اضغط «حفظ المشروع الحالي في السحابة».</p>'; return; }
  list.replaceChildren(...projects.map(p => {
    const row = document.createElement('div');
    row.className = 'project-row' + (p.id === open ? ' open' : '');
    const name = document.createElement('div');
    name.innerHTML = '<b></b><small></small><small class="keep"></small>';
    name.querySelector('b').textContent = p.name + (p.id === open ? ' (مفتوح)' : '');
    name.querySelector('small').textContent = 'آخر تعديل ' + fmtDate(p.updated) + ' · ' + fmtSize(p.size);
    name.querySelector('.keep').textContent = retentionLabel(p);
    const actions = document.createElement('div');
    actions.className = 'project-actions';
    for (const [label, act] of [['فتح', 'open'], ['تنزيل', 'download'], ['النسخ السابقة', 'versions'], ['حذف', 'delete']]) {
      const b = document.createElement('button');
      b.type = 'button'; b.textContent = label; b.dataset.act = act; b.dataset.id = p.id;
      if (act === 'delete') b.className = 'danger-text';
      actions.append(b);
    }
    row.append(name, actions);
    return row;
  }));
}

async function openProject(id) {
  try {
    const out = await call('GET', 'projects/' + id);
    window.hayyanarsum.loadProject(out.project.data);
    store.set(OPEN, id);
    lastSaved = JSON.stringify(window.hayyanarsum.getProject());
    track('project_open');
    renderProjects(); renderCloudState();
    document.querySelector('[data-view="workspace"]').click();
  } catch (error) { alert(message(error.message)); }
}

async function saveToCloud({ asNew = false } = {}) {
  if (!me) { showAuth('login'); return; }
  const data = window.hayyanarsum.getProject();
  const body = JSON.stringify(data);
  const name = (data.project?.name || '').trim() || 'مشروع ' + fmtDate(Date.now());
  const id = asNew ? null : openProjectId();
  if (id && body === lastSaved) return;
  saving = true; pending = true; renderCloudState();
  try {
    const out = id ? await call('PUT', 'projects/' + id, { name, data }) : await call('POST', 'projects', { name, data });
    if (!id) { store.set(OPEN, out.project.id); track('project_create'); }
    lastSaved = body;
    const i = projects.findIndex(p => p.id === out.project.id);
    if (i >= 0) projects[i] = out.project; else projects.unshift(out.project);
    pending = false;
    renderProjects();
  } catch (error) {
    if (error.message === 'not-found') store.set(OPEN, null);
    renderCloudState('لم يُحفظ في السحابة: ' + message(error.message));
    saving = false; return;
  }
  saving = false;
  renderCloudState();
}

function scheduleSave() {
  if (!me || !openProjectId()) return;
  pending = JSON.stringify(window.hayyanarsum.getProject()) !== lastSaved;
  if (!pending) return;
  renderCloudState();
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { if (!saving) saveToCloud(); }, 3000);
}

async function markDownloaded(id = openProjectId()) {
  if (!me || !id) return;
  try {
    const out = await call('POST', `projects/${id}/downloaded`, {});
    const i = projects.findIndex(p => p.id === id);
    if (i >= 0) projects[i] = out.project;
    renderProjects();
  } catch { /* offline */ }
}

async function downloadProject(id) {
  try {
    const out = await call('GET', 'projects/' + id);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(out.project.data, null, 2)], { type: 'application/json' }));
    a.download = (out.project.name || 'hayyanarsum').replace(/[\\/:*?"<>|#&']/g, ' ').trim() + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 500);
    track('export_json');
    await markDownloaded(id);
  } catch (error) { alert(message(error.message)); }
}

async function showVersions(id) {
  try {
    const { versions } = await call('GET', `projects/${id}/versions`);
    if (!versions.length) { alert('لا توجد نسخ سابقة لهذا المشروع بعد. تُحفظ نسخة كل 10 دقائق من العمل، ونحتفظ بآخر 5 نسخ.'); return; }
    const list = versions.map((v, i) => `${i + 1}. ${new Date(v.saved).toLocaleString('ar-SA-u-nu-latn')}`).join('\n');
    const pick = Number(prompt('اكتب رقم النسخة التي تريد استعادتها:\n' + list));
    const v = versions[pick - 1];
    if (!v) return;
    const out = await call('GET', `projects/${id}/versions/${v.saved}`);
    if (openProjectId() !== id) await openProject(id);
    window.hayyanarsum.loadProject(out.data);
    await saveToCloud();
  } catch (error) { alert(message(error.message)); }
}

function offerUpload() {
  if (confirm('عندك رسم على هذا الجهاز. هل تريد حفظه في حسابك على السحابة لتفتحه من أي جهاز؟')) saveToCloud({ asNew: true });
}

// ---- ai panel ----
let program = null;
let texts = [];
function setAiStatus(text, busy = false) { $('aiStatus').textContent = text; $('aiRun').disabled = busy; $('aiEdit').disabled = busy || !program; }
function applyFloor(i) {
  $('briefDescription').value = texts[i] ?? '';
  $('aiFloors').querySelectorAll('button').forEach((b, j) => b.classList.toggle('active', i === j));
  $('briefExtractForm').requestSubmit();
}
function showProgram(out) {
  program = out.program;
  texts = out.texts;
  const floors = $('aiFloors');
  floors.replaceChildren(...program.floors.map((f, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = f.label + ' · ' + spaces(f.rooms.length);
    b.onclick = () => applyFloor(i);
    return b;
  }));
  floors.hidden = program.floors.length < 2;
  $('aiQuestions').replaceChildren(...program.questions.map(q => Object.assign(document.createElement('li'), { textContent: q })));
  $('aiQuestionsBox').hidden = !program.questions.length;
  $('aiEditBox').hidden = false;
  applyFloor(0);
}
async function runAi(edit) {
  if (!me) { showAuth('login'); setAiStatus('سجّل الدخول لاستخدام ai المجاني.'); return; }
  const description = $('aiDescription').value.trim();
  const instruction = $('aiInstruction').value.trim();
  if (!edit && description.length < 8) { setAiStatus('اكتب وصفاً أطول قليلاً لما تريد تصميمه.'); return; }
  if (edit && !instruction) { setAiStatus('اكتب التعديل المطلوب.'); return; }
  setAiStatus('ai يحلل الطلب… قد يستغرق ذلك بضع ثوانٍ.', true);
  try {
    const out = await call('POST', edit ? 'ai/edit' : 'ai/brief', edit ? { program, instruction } : { description });
    showProgram(out);
    if (edit) $('aiInstruction').value = '';
    setAiStatus(edit ? 'عُدّل البرنامج. راجع البيانات أدناه ثم عاين التوزيع.' : 'جُهّز برنامج الفراغات. راجع البيانات أدناه، ثم اضغط «معاينة التوزيع» وأضفه إلى الرسم.');
  } catch (error) {
    setAiStatus(message(error.message));
  }
}

// ---- wiring ----
function wire() {
  $('accountBtn').onclick = () => (me ? document.querySelector('[data-view="projects"]').click() : showAuth('login'));
  document.querySelectorAll('[data-auth-tab]').forEach(b => { b.onclick = () => showAuth(b.dataset.authTab); });
  document.querySelectorAll('[data-auth-form]').forEach(f => { f.onsubmit = e => { e.preventDefault(); submitAuth(f); }; });
  $('authClose').onclick = () => $('authDialog').close();
  $('recoveryCopy').onclick = () => navigator.clipboard?.writeText($('recoveryCode').textContent).then(() => { $('recoveryCopy').textContent = 'نُسخ'; });
  $('recoveryDone').onclick = () => $('recoveryDialog').close();
  $('guestLogin').onclick = () => showAuth('login');
  $('guestSignup').onclick = () => showAuth('signup');
  $('cloudSave').onclick = () => saveToCloud();
  $('cloudNew').onclick = () => {
    if (!confirm('سيُفتح مشروع فارغ جديد. المشروع الحالي يبقى محفوظاً في السحابة إن كان محفوظاً. متابعة؟')) return;
    store.set(OPEN, null); window.hayyanarsum.newProject(); lastSaved = ''; renderProjects(); renderCloudState();
    document.querySelector('[data-view="workspace"]').click();
  };
  $('projectList').onclick = e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const { act, id } = b.dataset;
    if (act === 'open') openProject(id);
    if (act === 'download') downloadProject(id);
    if (act === 'versions') showVersions(id);
    if (act === 'delete' && confirm('حذف هذا المشروع من السحابة نهائياً؟ لا يمكن التراجع.')) {
      call('DELETE', 'projects/' + id).then(() => { if (openProjectId() === id) store.set(OPEN, null); loadProjects(); }).catch(err => alert(message(err.message)));
    }
  };
  $('profileForm').onsubmit = async e => {
    e.preventDefault();
    try { me = (await call('POST', 'me', Object.fromEntries(new FormData(e.target)))).user; renderAccount(); $('profileStatus').textContent = 'حُفظت بياناتك.'; }
    catch (error) { $('profileStatus').textContent = message(error.message); }
  };
  $('passwordForm').onsubmit = async e => {
    e.preventDefault();
    try { await call('POST', 'me/password', Object.fromEntries(new FormData(e.target))); e.target.reset(); $('passwordStatus').textContent = 'تغيّرت كلمة المرور.'; }
    catch (error) { $('passwordStatus').textContent = message(error.message); }
  };
  $('exportMyData').onclick = async () => {
    try {
      const out = await call('GET', 'me/export');
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
      a.download = 'hayyanarsum-my-data.json'; a.click();
      for (const p of out.projects) await markDownloaded(p.id);
    } catch (error) { alert(message(error.message)); }
  };
  $('deleteAccount').onclick = async () => {
    const password = prompt('سيُحذف حسابك وكل مشاريعك من السحابة نهائياً. اكتب كلمة المرور للتأكيد:');
    if (!password) return;
    try { await call('DELETE', 'me', { password }); setToken(null); me = null; store.set(OPEN, null); renderAccount(); alert('حُذف حسابك.'); }
    catch (error) { alert(message(error.message)); }
  };
  $('logoutBtn').onclick = async () => {
    await call('POST', 'auth/logout', {}).catch(() => {});
    setToken(null); me = null; store.set(OPEN, null); renderAccount();
  };
  $('aiRun').onclick = () => runAi(false);
  $('aiEdit').onclick = () => runAi(true);
  document.addEventListener('hayyanarsum:render', scheduleSave);
  document.addEventListener('hayyanarsum:install', e => track(e.detail));
  document.addEventListener('hayyanarsum:download', e => {
    const ext = String(e.detail?.name || '').split('.').pop().toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10);
    track('export_' + (ext || 'file'));
    if (['json', 'dxf', 'ifc', 'svg'].includes(ext)) markDownloaded();
  });
  document.addEventListener('click', e => {
    const tool = e.target.closest('[data-tool]');
    if (tool) track('tool_' + tool.dataset.tool.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 12));
  });
  for (const id of ['importJSON', 'importDXF']) $(id)?.addEventListener('change', () => track('import_' + id.slice(6).toLowerCase()));
  addEventListener('beforeunload', () => { if (pending && me && openProjectId()) saveToCloud(); });
}

async function start() {
  wire();
  if (matchMedia('(display-mode: standalone)').matches || navigator.standalone) trackOncePerDay('launch_standalone');
  trackOncePerDay('visit');
  try {
    config = { ...config, ...await call('GET', 'config') };
    if (config.announcement) { $('announcement').textContent = config.announcement; $('announcement').hidden = false; }
    $('aiPanel').hidden = !config.ai;
  } catch { $('aiPanel').hidden = true; }
  if (token) { try { me = (await call('GET', 'me')).user; } catch { /* signed out */ } }
  renderAccount();
  if (me && openProjectId()) {
    try {
      const out = await call('GET', 'projects/' + openProjectId());
      const local = JSON.stringify(window.hayyanarsum.getProject());
      const cloud = out.project.data;
      if (local !== JSON.stringify(cloud) && out.project.updated > Number(store.get('hayyanarsum-local-saved') || 0)) window.hayyanarsum.loadProject(cloud);
      lastSaved = JSON.stringify(window.hayyanarsum.getProject());
    } catch (error) { if (error.message === 'not-found') store.set(OPEN, null); }
    renderCloudState();
  }
}

if (typeof document !== 'undefined' && document.getElementById) {
  if (window.hayyanarsum) start();
  else document.addEventListener('hayyanarsum:ready', start, { once: true });
}
