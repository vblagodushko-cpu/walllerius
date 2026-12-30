/** Історія браузера для модалок і підтвердження виходу з порталу. */

const overlays = [];
let ignorePop = 0;
let listening = false;
let exitGuardOn = false;
let leaving = false;

function historyApi() {
  return window.history;
}

function pushMarker(marker) {
  historyApi().pushState({ rozaBack: marker }, '');
}

export function overlayCount() {
  return overlays.length;
}

export function pushOverlay(close) {
  const entry = { close };
  overlays.push(entry);
  pushMarker('overlay');
  return entry;
}

export function releaseOverlay(entry) {
  const index = overlays.lastIndexOf(entry);
  if (index === -1) return false;
  overlays.splice(index, 1);
  ignorePop += 1;
  historyApi().back();
  return true;
}

function closeTopOverlay() {
  const entry = overlays.pop();
  if (!entry) return false;
  entry.close();
  return true;
}

function isMobileBack() {
  return window.matchMedia('(pointer: coarse), (max-width: 767px)').matches;
}

function armExitGuard() {
  if (!exitGuardOn) return;
  const state = historyApi().state;
  if (state && state.rozaBack === 'exit') return;
  pushMarker('exit');
}

function onPopState() {
  if (ignorePop > 0) {
    ignorePop -= 1;
    return;
  }
  if (leaving) return;
  if (closeTopOverlay()) return;
  if (!exitGuardOn) return;

  if (!isMobileBack()) {
    leaving = true;
    historyApi().back();
    return;
  }

  const stay = !window.confirm('Вийти з сайту?');
  if (stay) {
    armExitGuard();
    return;
  }
  leaving = true;
  historyApi().back();
}

export function installPortalBackGuard() {
  if (typeof window === 'undefined') return () => {};
  exitGuardOn = true;
  leaving = false;
  armExitGuard();
  if (!listening) {
    window.addEventListener('popstate', onPopState);
    listening = true;
  }
  return () => {
    exitGuardOn = false;
  };
}

export function ensureOverlayListener() {
  if (typeof window === 'undefined' || listening) return;
  window.addEventListener('popstate', onPopState);
  listening = true;
}

/** Лише для тестів. */
export function resetOverlayBackGuardForTests() {
  overlays.length = 0;
  ignorePop = 0;
  listening = false;
  exitGuardOn = false;
  leaving = false;
}
