// Install button and service worker registration for Hayyanarsum.
// The button only appears where installing is really possible; on iPhone/iPad
// (no install prompt in Safari) it opens short "Add to Home Screen" steps instead.

export function platformOf(ua = '', touchPoints = 0) {
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && touchPoints > 1)) return 'ios';
  if (/Android/i.test(ua)) return 'android';
  if (/Windows/i.test(ua)) return 'windows';
  if (/Macintosh|Mac OS X/i.test(ua)) return 'macos';
  if (/Linux|CrOS/i.test(ua)) return 'linux';
  return 'other';
}

export function isStandalone(win) {
  return Boolean(win.matchMedia?.('(display-mode: standalone)').matches ||
    win.matchMedia?.('(display-mode: window-controls-overlay)').matches ||
    win.navigator?.standalone === true);
}

const DISMISS_KEY = 'hayyanarsum-install-dismissed';

function safeGet(key) { try { return localStorage.getItem(key); } catch { return null; } }
function safeSet(key, value) { try { localStorage.setItem(key, value); } catch { /* storage blocked */ } }

export function setupInstall(win = window) {
  const doc = win.document;
  const button = doc.getElementById('installBtn');
  const help = doc.getElementById('iosInstall');
  const state = doc.getElementById('installState');
  if (!button) return;
  const platform = platformOf(win.navigator.userAgent, win.navigator.maxTouchPoints);
  let deferred = null;

  const showInstalled = () => {
    button.hidden = true;
    if (state) { state.hidden = false; state.textContent = 'التطبيق مثبت'; }
  };

  if (isStandalone(win)) { showInstalled(); return; }

  const emit = type => doc.dispatchEvent(new CustomEvent('hayyanarsum:install', { detail: type }));
  const capture = event => {
    event.preventDefault();
    if (deferred === event) return;
    deferred = event;
    emit('install_prompt');
    if (safeGet(DISMISS_KEY) !== '1') button.hidden = false;
  };
  if (win.__installPrompt) capture(win.__installPrompt);
  win.addEventListener('beforeinstallprompt', capture);

  win.addEventListener('appinstalled', () => { deferred = null; emit('installed'); showInstalled(); });

  if (platform === 'ios' && help && safeGet(DISMISS_KEY) !== '1') button.hidden = false;

  button.addEventListener('click', async () => {
    if (deferred) {
      deferred.prompt();
      const { outcome } = await deferred.userChoice;
      emit(outcome === 'accepted' ? 'install_accepted' : 'install_dismissed');
      deferred = null;
      if (outcome !== 'accepted') button.hidden = true;
      return;
    }
    if (platform === 'ios' && help) help.showModal ? help.showModal() : (help.open = true);
  });

  help?.querySelector('[data-close]')?.addEventListener('click', () => help.close?.());
  help?.querySelector('[data-dismiss]')?.addEventListener('click', () => {
    safeSet(DISMISS_KEY, '1'); button.hidden = true; help.close?.();
  });
}

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => setupInstall());
  else setupInstall();
}
