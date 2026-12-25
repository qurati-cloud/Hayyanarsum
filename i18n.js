// Runtime translation for Hayyanarsum: Arabic is the source language; English and French
// come from i18n/dict.json ({ arabicKey: [en, fr] }). Static text, attributes and messages
// the app writes later are translated as they appear. Numbers in a text are matched as "#".

export const LANGS = { ar: { dir: 'rtl', label: 'العربية' }, en: { dir: 'ltr', label: 'English' }, fr: { dir: 'ltr', label: 'Français' } };
const STORE = 'hayyanarsum-lang';
const AR = /[\u0621-\u064A\u066E-\u06D3]/;
const NUM = /[0-9\u0660-\u0669\u06F0-\u06F9]+(?:[.,٫][0-9\u0660-\u0669\u06F0-\u06F9]+)?/g;
const EDGE_L = /^[\s·:،؛|()[\]«»"“”\-–—/+=×%✓✕→←….,!?؟#]+/;
const EDGE_R = /[\s·:،؛|()[\]«»"“”\-–—/+=×%✓✕→←…,#]+$/;
const SPLIT = /(\s*[·:،؛|()[\]«»"“”\-–—/+=×%✓✕→←…]+\s*|\s*[0-9\u0660-\u0669\u06F0-\u06F9]+(?:[.,٫][0-9\u0660-\u0669\u06F0-\u06F9]+)?\s*)/;
const ATTRS = ['placeholder', 'title', 'aria-label', 'alt'];
const latinDigits = s => s.replace(/[\u0660-\u0669]/g, d => d.charCodeAt(0) - 0x660).replace(/[\u06F0-\u06F9]/g, d => d.charCodeAt(0) - 0x6F0).replace('٫', '.');
const latinPunct = s => s.replace(/،/g, ',').replace(/؛/g, ';').replace(/؟/g, '?');

export function makeTranslator(dict, index) {
  const look = key => { const v = dict[key]; return v ? v[index] : null; };
  function lookupFull(text) {
    const nums = (text.match(NUM) || []).map(latinDigits);
    const key = text.replace(NUM, '#');
    let hit = look(key);
    let pre = '', post = '';
    if (!hit) {
      pre = (key.match(EDGE_L) || [''])[0]; post = (key.match(EDGE_R) || [''])[0];
      const core = key.slice(pre.length, key.length - post.length);
      hit = core && look(core);
      if (!hit) return null;
    }
    let i = 0;
    const filled = hit.replace(/#/g, () => (i < nums.length ? nums[i++] : '#'));
    // numbers that sat in the trimmed edges stay where they were
    const rest = n => n.replace(/#/g, () => (i < nums.length ? nums[i++] : '#'));
    return latinPunct(rest(pre)) + filled + latinPunct(rest(post));
  }
  return function translate(raw) {
    if (!raw || !AR.test(raw)) return null;
    const lead = raw.match(/^\s*/)[0], trail = raw.match(/\s*$/)[0];
    const text = raw.replace(/\s+/g, ' ').trim();
    const full = lookupFull(text);
    if (full) return lead + full + trail;
    const parts = text.split(SPLIT);
    let changed = false;
    const out = parts.map(part => {
      if (!part || !AR.test(part)) return latinPunct(latinDigits(part));
      const t = lookupFull(part.trim());
      if (t) { changed = true; return part.replace(part.trim(), t); }
      return part;
    }).join('');
    return changed ? lead + out + trail : null;
  }
}

let dict = null;
let lang = 'ar';
let translate = null;
const original = new WeakMap(); // node -> { text, shown }
const originalAttr = new WeakMap(); // element -> { attr: { text, shown } }
let observer = null;
let busy = false;

const skip = el => el && (el.closest?.('script,style,[data-no-i18n],.cad-text,#recoveryCode') || el.isContentEditable);
const skipText = el => skip(el) || Boolean(el?.closest?.('textarea'));

const INDIC = /[\u0660-\u0669\u06F0-\u06F9]/;
const westernDigits = text => text.replace(/[\u0660-\u0669]/g, d => d.charCodeAt(0) - 0x660).replace(/[\u06F0-\u06F9]/g, d => d.charCodeAt(0) - 0x6F0)
  .replace(/(\d)\u066B(\d)/g, '$1.$2').replace(/(\d)\u066C(\d)/g, '$1,$2');
function setText(node) {
  const rec = original.get(node);
  const current = node.nodeValue;
  const source = rec && current === rec.shown ? rec.text : current;
  if (!AR.test(source)) {
    if (lang !== 'ar' && INDIC.test(source)) {
      const shown = westernDigits(source);
      original.set(node, { text: source, shown });
      if (current !== shown) node.nodeValue = shown;
      return;
    }
    if (rec && current === rec.shown) node.nodeValue = rec.text;
    original.delete(node);
    return;
  }
  const shown = lang === 'ar' || !translate ? source : translate(source) ?? source;
  original.set(node, { text: source, shown });
  if (current !== shown) node.nodeValue = shown;
}
function setAttrs(el) {
  if (el.tagName === 'OPTION' && !el.hasAttribute('value') && AR.test(el.textContent)) el.setAttribute('value', el.textContent);
  let recs = originalAttr.get(el);
  for (const a of ATTRS) {
    const current = el.getAttribute(a);
    if (current == null) continue;
    const rec = recs?.[a];
    const source = rec && current === rec.shown ? rec.text : current;
    if (!AR.test(source)) continue;
    const shown = lang === 'ar' || !translate ? source : translate(source) ?? source;
    if (!recs) { recs = {}; originalAttr.set(el, recs); }
    recs[a] = { text: source, shown };
    if (current !== shown) el.setAttribute(a, shown);
  }
}
function walk(root) {
  if (root.nodeType === 3) { if (!skipText(root.parentElement)) setText(root); return; }
  if (root.nodeType !== 1 || skip(root)) return;
  setAttrs(root);
  const w = document.createTreeWalker(root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: n => (skip(n.nodeType === 1 ? n : n.parentElement) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = w.nextNode(); n; n = w.nextNode()) { if (n.nodeType === 1) setAttrs(n); else if (!skipText(n.parentElement)) setText(n); }
}
let titleSource = null;
function applyAll() {
  busy = true;
  document.documentElement.lang = lang;
  document.documentElement.dir = LANGS[lang].dir;
  document.body.classList.toggle('ltr', lang !== 'ar');
  if (titleSource == null) titleSource = document.title;
  document.title = lang === 'ar' ? titleSource : translate(titleSource) ?? titleSource;
  walk(document.body);
  busy = false;
}
function observe() {
  observer = new MutationObserver(list => {
    if (busy) return;
    busy = true;
    for (const m of list) {
      if (m.type === 'characterData') { if (!skipText(m.target.parentElement)) setText(m.target); }
      else if (m.type === 'attributes') { if (!skip(m.target)) setAttrs(m.target); }
      else m.addedNodes.forEach(walk);
    }
    busy = false;
  });
  observer.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS });
}

export async function setLanguage(next) {
  if (!LANGS[next]) next = 'ar';
  try { localStorage.setItem(STORE, next); } catch { /* blocked */ }
  if (next !== 'ar' && !dict) {
    try { dict = await (await fetch(new URL('i18n/dict.json', import.meta.url))).json(); } catch { dict = {}; }
  }
  lang = next;
  translate = makeTranslator(dict || {}, next === 'fr' ? 1 : 0);
  applyAll();
  document.querySelectorAll('[data-lang-select]').forEach(s => { s.value = next; });
  document.dispatchEvent(new CustomEvent('hayyanarsum:lang', { detail: next }));
}
export const currentLanguage = () => lang;

if (typeof document !== 'undefined' && document.getElementById) {
  const start = () => {
    document.querySelectorAll('[data-lang-select]').forEach(s => {
      s.innerHTML = Object.entries(LANGS).map(([k, v]) => `<option value="${k}">${v.label}</option>`).join('');
      s.setAttribute('data-no-i18n', '');
      s.onchange = () => setLanguage(s.value);
    });
    let saved = null;
    try { saved = localStorage.getItem(STORE); } catch { /* blocked */ }
    const fromUrl = new URLSearchParams(location.search).get('lang');
    observe();
    setLanguage(LANGS[fromUrl] ? fromUrl : saved || 'ar');
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
}
