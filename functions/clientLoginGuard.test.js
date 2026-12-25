const test = require("node:test");
const assert = require("node:assert/strict");
const bcrypt = require("bcryptjs");
const {
  MAX_CLIENT_LOGIN_ATTEMPTS,
  CLIENT_LOGIN_WINDOW_MS,
  loginAttemptKey,
  nextAttemptState,
  passwordMatches,
} = require("./clientLoginGuard");

test("ключ спроб бере нормалізований телефон", () => {
  assert.equal(loginAttemptKey({ phone10: "0501234567" }), "phone_0501234567");
  assert.equal(loginAttemptKey({ clientId: "C 12/3" }), "id_C_12_3");
});

test("перша спроба відкриває вікно", () => {
  const next = nextAttemptState({}, 1_000);
  assert.equal(next.allowed, true);
  assert.deepEqual(next.state, { windowStart: 1_000, count: 1 });
});

test("двадцята спроба ще дозволена, двадцять перша вже ні", () => {
  const start = 5_000;
  let state = {};
  for (let i = 1; i <= MAX_CLIENT_LOGIN_ATTEMPTS; i += 1) {
    const next = nextAttemptState(state, start + i);
    assert.equal(next.allowed, true, `спроба ${i}`);
    state = next.state;
  }
  assert.equal(state.count, MAX_CLIENT_LOGIN_ATTEMPTS);
  const blocked = nextAttemptState(state, start + 50);
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.state.count, MAX_CLIENT_LOGIN_ATTEMPTS);
});

test("після вікна лічильник починається знову", () => {
  const blocked = nextAttemptState(
    { windowStart: 1_000, count: MAX_CLIENT_LOGIN_ATTEMPTS },
    1_000 + CLIENT_LOGIN_WINDOW_MS
  );
  assert.equal(blocked.allowed, true);
  assert.equal(blocked.state.count, 1);
});

test("порожній хеш не пускає навіть після dummy-порівняння", async () => {
  const hash = await bcrypt.hash("secret-pass", 4);
  assert.equal(await passwordMatches("secret-pass", hash), true);
  assert.equal(await passwordMatches("wrong-pass", hash), false);
  assert.equal(await passwordMatches("secret-pass", ""), false);
});
