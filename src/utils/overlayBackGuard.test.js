import test from 'node:test';
import assert from 'node:assert/strict';
import {
  installPortalBackGuard,
  overlayCount,
  pushOverlay,
  releaseOverlay,
  resetOverlayBackGuardForTests,
} from './overlayBackGuard.js';

function installFakeWindow({ mobile = true, confirmResult = false } = {}) {
  const listeners = new Map();
  const stack = [{ state: null }];
  let index = 0;
  const history = {
    get state() { return stack[index].state; },
    pushState(state) {
      stack.splice(index + 1);
      stack.push({ state });
      index = stack.length - 1;
    },
    back() {
      if (index === 0) return;
      index -= 1;
      const event = { type: 'popstate' };
      for (const fn of listeners.get('popstate') || []) fn(event);
    },
  };
  globalThis.window = {
    history,
    confirm: () => confirmResult,
    matchMedia: () => ({ matches: mobile }),
    addEventListener(type, fn) {
      const list = listeners.get(type) || [];
      list.push(fn);
      listeners.set(type, list);
    },
    removeEventListener(type, fn) {
      listeners.set(type, (listeners.get(type) || []).filter((item) => item !== fn));
    },
  };
  return {
    history,
    depth: () => index,
    pressBack: () => history.back(),
  };
}

test('назад закриває верхню модалку і лишає сайт', () => {
  resetOverlayBackGuardForTests();
  const fake = installFakeWindow();
  installPortalBackGuard();
  let closed = 0;
  pushOverlay(() => { closed += 1; });
  fake.pressBack();
  assert.equal(closed, 1);
  assert.equal(overlayCount(), 0);
  assert.equal(fake.depth(), 1);
});

test('закриття хрестиком знімає запис історії без повторного закриття', () => {
  resetOverlayBackGuardForTests();
  const fake = installFakeWindow();
  installPortalBackGuard();
  let closed = 0;
  const entry = pushOverlay(() => { closed += 1; });
  releaseOverlay(entry);
  assert.equal(closed, 0);
  assert.equal(overlayCount(), 0);
  assert.equal(fake.depth(), 1);
});

test('на телефоні без модалки назад питає і може лишити на сайті', () => {
  resetOverlayBackGuardForTests();
  const fake = installFakeWindow({ mobile: true, confirmResult: false });
  installPortalBackGuard();
  fake.pressBack();
  assert.equal(fake.depth(), 1);
  assert.equal(fake.history.state?.rozaBack, 'exit');
});
