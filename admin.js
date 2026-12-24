// Admin dashboard for Hayyanarsum. Every number comes from the database; nothing is estimated.
import { devices, days, projects as projectCount, requests } from './arabic.js';
const $ = id => document.getElementById(id);
const TOKEN = 'hayyanarsum-token';
let token = (() => { try { return localStorage.getItem(TOKEN); } catch { return null; } })();
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const n = v => Number(v || 0).toLocaleString('en-US');
const date = t => (t ? new Date(t).toLocaleString('ar-SA-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const PLATFORM = { android: 'Android', ios: 'iPhone وiPad', windows: 'Windows', macos: 'macOS', linux: 'Linux', other: 'أخرى', '': 'غير معروف' };

async function call(method, path, data) {
  const res = await fetch('/api/' + path, { method, headers: { ...(token ? { authorization: 'Bearer ' + token } : {}), ...(data ? { 'content-type': 'application/json' } : {}) }, body: data ? JSON.stringify(data) : undefined });
  const json = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(json.error || 'server'); e.status = res.status; throw e; }
  return json;
}

const kpi = (value, label, note = '') => `<div class="kpi"><b>${n(value)}</b><span>${esc(label)}</span>${note ? `<small>${esc(note)}</small>` : ''}</div>`;
function bars(rows, key, map = x => x) {
  if (!rows.length) return '<p class="muted">لا توجد بيانات بعد.</p>';
  const max = Math.max(...rows.map(r => r.n), 1);
  return rows.map(r => `<div class="bar"><span style="min-width:110px">${esc(map(r[key]) || 'غير معروف')}</span><i style="width:${Math.max(2, (r.n / max) * 100)}%"></i><b>${n(r.n)}</b></div>`).join('');
}
function chart(series, key, label) {
  if (!series.length) return '<p class="muted">لا توجد بيانات بعد.</p>';
  const max = Math.max(...series.map(s => s[key] || 0), 1);
  return `<div class="chart">${series.map(s => `<div style="height:${((s[key] || 0) / max) * 100}%" title="${esc(s.day)}: ${n(s[key])} ${esc(label)}"></div>`).join('')}</div>`;
}

async function overview() {
  const s = await call('GET', 'admin/stats');
  document.querySelector('[data-panel="overview"]').innerHTML = `
    <div class="kpis">
      ${kpi(s.users.total, 'إجمالي الحسابات', `+${n(s.users.week)} هذا الأسبوع · +${n(s.users.today)} اليوم`)}
      ${kpi(s.users.active_day, 'مستخدمون نشطون اليوم', `${n(s.users.active_month)} نشطون خلال 30 يوماً`)}
      ${kpi(s.devices.day, 'زوار اليوم (أجهزة)', `${devices(s.devices.month)} خلال 30 يوماً · ${devices(s.devices.all)} منذ البداية`)}
      ${kpi(s.installs.confirmed, 'تثبيتات مؤكدة', `فتح التطبيق المثبّت: ${devices(s.installs.standalone_users)}`)}
      ${kpi(s.projects.total, 'المشاريع في السحابة', `جديدة خلال 30 يوماً: ${projectCount(s.projects.month)} · ${(s.projects.bytes / 1e6).toFixed(1)} م.ب`)}
      ${kpi(s.ai.today, 'طلبات ai اليوم', `الحد اليومي: ${requests(s.ai.global_daily)} · خلال 30 يوماً: ${requests(s.ai.month)}`)}
      ${kpi(s.users.offices, 'مكاتب هندسية مسجلة', 'حسب اسم المكتب في الحسابات')}
      ${kpi(s.errors, 'أخطاء خلال 7 أيام', 'التفاصيل في تبويب الأخطاء')}
    </div>
    <div class="cards">
      <div class="card"><h3>الزوار يومياً (30 يوماً)</h3>${chart(s.series, 'visitors', 'زائر')}</div>
      <div class="card"><h3>الحسابات الجديدة يومياً</h3>${chart(s.series, 'signups', 'حساب')}</div>
      <div class="card"><h3>التثبيت</h3>
        <table><tr><th>المؤشر</th><th>أجهزة</th></tr>
        <tr><td>تثبيت مؤكد (أبلغ المتصفح بإتمامه)</td><td>${n(s.installs.confirmed)}</td></tr>
        <tr><td>وافق على نافذة التثبيت</td><td>${n(s.installs.accepted)}</td></tr>
        <tr><td>عُرضت عليه إمكانية التثبيت</td><td>${n(s.installs.prompted)}</td></tr>
        <tr><td>فتح التطبيق المثبّت (منذ البداية)</td><td>${n(s.installs.standalone_users)}</td></tr>
        <tr><td>فتح التطبيق المثبّت (30 يوماً)</td><td>${n(s.installs.standalone_month)}</td></tr></table>
        <div class="note">لا تُبلغ المتصفحات عن كل تثبيت أو إزالة. iPhone لا يبلغ عن التثبيت أبداً، لذلك يُحسب من فتح التطبيق المثبّت. الأرقام هنا أحداث مسجّلة فعلاً، وليست تقديراً.</div>
        <h3 style="margin-top:10px">حسب النظام</h3>${bars(s.installs.by_platform, 'platform', p => PLATFORM[p] || p)}</div>
      <div class="card"><h3>الأجهزة حسب النظام (30 يوماً)</h3>${bars(s.platforms, 'platform', p => PLATFORM[p] || p)}<h3 style="margin-top:10px">حسب المتصفح</h3>${bars(s.browsers, 'browser')}</div>
      <div class="card"><h3>الزوار حسب الدولة (30 يوماً)</h3>${bars(s.countries, 'country')}<h3 style="margin-top:10px">المستخدمون حسب المدينة (كما كتبوها)</h3>${bars(s.cities, 'city')}</div>
      <div class="card"><h3>التخصصات</h3>${bars(s.professions, 'profession')}</div>
      <div class="card"><h3>التصدير والاستيراد (30 يوماً)</h3>${bars(s.exports, 'type', t => t.replace('export_', 'تصدير ').replace('import_', 'استيراد ').toUpperCase())}</div>
      <div class="card"><h3>أكثر الأدوات استخداماً</h3>${bars(s.tools, 'type', t => t.replace('tool_', ''))}</div>
    </div>`;
  return s;
}

async function aiPanel() {
  const s = await call('GET', 'admin/stats');
  document.querySelector('[data-panel="ai"]').innerHTML = `<div class="kpis">
    ${kpi(s.ai.today, 'طلبات اليوم', 'الحد اليومي للتطبيق ' + n(s.ai.global_daily))}
    ${kpi(s.ai.month, 'طلبات 30 يوماً')}
    ${kpi(s.ai.failed_month, 'طلبات فشلت خلال 30 يوماً')}
  </div><div class="cards"><div class="card"><h3>طلبات ai يومياً</h3>${chart(s.series, 'ai', 'طلب')}</div>
  <div class="card"><h3>كيف يبقى مجانياً؟</h3><p>يعمل ai على الحصة المجانية اليومية في Cloudflare Workers AI. الطلب الواحد يستهلك تقريباً 1–2% منها، لذلك الحد اليومي الافتراضي 60 طلباً. عند الوصول للحد يعود المستخدم للاستخراج المحلي تلقائياً، ولا تُدفع أي تكلفة. يمكنك تعديل الحدود من «الإعدادات».</p><p class="muted">النموذج: Llama 3.3 70B (Workers AI).</p></div></div>`;
}

async function users(q = '') {
  const { users: list } = await call('GET', 'admin/users?q=' + encodeURIComponent(q));
  $('usersTable').innerHTML = list.length ? `<table><tr><th>المستخدم</th><th>التخصص</th><th>المدينة</th><th>المشاريع</th><th>التسجيل</th><th>آخر نشاط</th><th>الحالة</th><th></th></tr>${list.map(u => `
    <tr><td><b>${esc(u.name || '—')}</b><br><small dir="ltr">${esc(u.email)}</small>${u.office ? `<br><small>${esc(u.office)}</small>` : ''}</td><td>${esc(u.profession || '—')}</td><td>${esc(u.city || '—')}</td><td>${n(u.projects)}</td>
    <td>${date(u.created)}</td><td>${date(u.last_seen)}</td>
    <td>${u.status === 'active' ? '<span class="pill">فعّال</span>' : '<span class="pill off">موقوف</span>'} ${u.role === 'admin' ? '<span class="pill admin">مدير</span>' : ''}</td>
    <td class="row-actions" data-id="${esc(u.id)}" data-email="${esc(u.email)}">
      ${u.status === 'active' ? '<button data-act="suspend">إيقاف</button>' : '<button data-act="activate">تفعيل</button>'}
      <button data-act="reset">كلمة مرور مؤقتة</button>
      ${u.role === 'admin' ? '<button data-act="unadmin">إزالة الإدارة</button>' : '<button data-act="admin">جعله مديراً</button>'}
      <button data-act="delete" class="danger-text">حذف</button></td></tr>`).join('')}</table>` : '<p class="muted">لا يوجد مستخدمون مطابقون.</p>';
}

async function settings() {
  const { settings: s } = await call('GET', 'admin/settings');
  const f = $('settingsForm');
  for (const [k, v] of Object.entries(s)) if (f.elements[k]) f.elements[k].value = v;
}
async function errors() {
  const { errors: list } = await call('GET', 'admin/errors');
  $('errorsTable').innerHTML = list.length ? `<table><tr><th>الوقت</th><th>الجهاز</th><th>التفاصيل</th></tr>${list.map(e => `<tr><td>${date(e.at)}</td><td>${esc(PLATFORM[e.platform] || e.platform)} · ${esc(e.browser)}</td><td dir="ltr" style="text-align:left"><small>${esc(e.detail)}</small></td></tr>`).join('')}</table>` : '<p class="muted">لا توجد أخطاء مسجلة.</p>';
}
async function audit() {
  const { audit: list } = await call('GET', 'admin/audit');
  const LABEL = { 'setup-admin': 'تفعيل حساب المدير', 'user-update': 'تعديل حالة مستخدم', 'user-reset-password': 'كلمة مرور مؤقتة', 'user-delete': 'حذف مستخدم', settings: 'تعديل الإعدادات' };
  $('auditTable').innerHTML = list.length ? `<table><tr><th>الوقت</th><th>المدير</th><th>الإجراء</th><th>التفاصيل</th></tr>${list.map(a => `<tr><td>${date(a.at)}</td><td dir="ltr">${esc(a.email)}</td><td>${esc(LABEL[a.action] || a.action)}</td><td><small>${esc(a.detail || a.target)}</small></td></tr>`).join('')}</table>` : '<p class="muted">لا توجد إجراءات بعد.</p>';
}

const loaders = { overview, users: () => users($('userSearch').value), ai: aiPanel, settings, errors, audit };
async function show(tab) {
  document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('[data-panel]').forEach(p => { p.hidden = p.dataset.panel !== tab; });
  try { await loaders[tab](); } catch (error) { if (error.status === 401) return needLogin(); alert('تعذّر التحميل: ' + error.message); }
}

function needLogin(note) {
  $('main').hidden = true; $('login').hidden = false;
  if (note) $('loginNote').textContent = note;
}

async function start() {
  const setup = new URLSearchParams(location.hash.slice(1)).get('setup');
  if (!token) return needLogin(setup ? 'سجّل الدخول بحسابك في التطبيق (أو أنشئ حساباً من التطبيق أولاً)، وسيصبح حسابك مديراً تلقائياً.' : undefined);
  try {
    const { user } = await call('GET', 'me');
    if (setup && user.role !== 'admin') {
      await call('POST', 'admin/setup', { key: setup });
      history.replaceState(null, '', '/admin');
      user.role = 'admin';
    }
    if (user.role !== 'admin') return needLogin('هذا الحساب ليس حساب مدير.');
    $('who').textContent = user.email;
    $('login').hidden = true; $('main').hidden = false;
    show('overview');
  } catch (error) {
    if (error.message === 'setup') return needLogin('رابط التفعيل غير صالح أو استُخدم من قبل.');
    needLogin();
  }
}

$('loginForm').onsubmit = async e => {
  e.preventDefault();
  try {
    const out = await call('POST', 'auth/login', Object.fromEntries(new FormData(e.target)));
    token = out.token;
    try { localStorage.setItem(TOKEN, token); } catch { /* blocked */ }
    start();
  } catch { $('loginError').textContent = 'البريد أو كلمة المرور غير صحيحة.'; }
};
document.querySelectorAll('[data-tab]').forEach(b => { b.onclick = () => show(b.dataset.tab); });
$('userSearchBtn').onclick = () => users($('userSearch').value);
$('userSearch').onkeydown = e => { if (e.key === 'Enter') users(e.target.value); };
$('usersTable').onclick = async e => {
  const b = e.target.closest('[data-act]');
  if (!b) return;
  const { id, email } = b.parentElement.dataset;
  const act = b.dataset.act;
  try {
    if (act === 'suspend' && confirm(`إيقاف حساب ${email}؟ سيُسجَّل خروجه فوراً.`)) await call('POST', 'admin/users/' + id, { status: 'suspended' });
    if (act === 'activate') await call('POST', 'admin/users/' + id, { status: 'active' });
    if (act === 'admin' && confirm(`منح ${email} صلاحيات المدير الكاملة؟`)) await call('POST', 'admin/users/' + id, { role: 'admin' });
    if (act === 'unadmin') await call('POST', 'admin/users/' + id, { role: 'user' });
    if (act === 'reset' && confirm(`إنشاء كلمة مرور مؤقتة لـ ${email}؟`)) {
      const { password } = await call('POST', `admin/users/${id}/reset`, {});
      prompt('كلمة المرور المؤقتة. أرسلها للمستخدم واطلب منه تغييرها بعد الدخول:', password);
    }
    if (act === 'delete' && prompt(`لحذف ${email} وكل مشاريعه نهائياً، اكتب: حذف`) === 'حذف') await call('DELETE', 'admin/users/' + id);
    users($('userSearch').value);
  } catch (error) { alert('تعذّر التنفيذ: ' + error.message); }
};
$('settingsForm').onsubmit = async e => {
  e.preventDefault();
  try { await call('POST', 'admin/settings', Object.fromEntries(new FormData(e.target))); $('settingsStatus').textContent = 'حُفظت الإعدادات.'; settings(); }
  catch (error) { $('settingsStatus').textContent = 'تعذّر الحفظ: ' + error.message; }
};
start();
