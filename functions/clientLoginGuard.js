const bcrypt = require("bcryptjs");

const MAX_CLIENT_LOGIN_ATTEMPTS = 20;
const CLIENT_LOGIN_WINDOW_MS = 15 * 60 * 1000;
const GENERIC_LOGIN_ERROR = "Невірний телефон або пароль.";
const LOGIN_LOCKED_ERROR = "Забагато спроб входу. Спробуйте пізніше.";
const DUMMY_PASSWORD_HASH = bcrypt.hashSync("client-login-dummy", 10);

function loginAttemptKey({ phone10, clientId }) {
  if (phone10) return `phone_${phone10}`;
  const id = String(clientId || "")
    .replace(/[^a-zA-Z0-9_-]/g, "_")
    .slice(0, 128);
  return `id_${id || "unknown"}`;
}

function nextAttemptState(
  prev,
  now,
  windowMs = CLIENT_LOGIN_WINDOW_MS,
  maxAttempts = MAX_CLIENT_LOGIN_ATTEMPTS
) {
  const windowStart = Number(prev?.windowStart || 0);
  const count = Number(prev?.count || 0);
  if (!windowStart || now - windowStart >= windowMs) {
    return { allowed: true, state: { windowStart: now, count: 1 } };
  }
  if (count >= maxAttempts) {
    return { allowed: false, state: { windowStart, count } };
  }
  return { allowed: true, state: { windowStart, count: count + 1 } };
}

async function passwordMatches(password, hash) {
  const target = hash || DUMMY_PASSWORD_HASH;
  const ok = await bcrypt.compare(String(password || ""), target);
  return Boolean(hash) && ok;
}

module.exports = {
  MAX_CLIENT_LOGIN_ATTEMPTS,
  CLIENT_LOGIN_WINDOW_MS,
  GENERIC_LOGIN_ERROR,
  LOGIN_LOCKED_ERROR,
  loginAttemptKey,
  nextAttemptState,
  passwordMatches,
};
