// Пошук і фільтри по замовленнях клієнта, уже завантажених за вибраний період.

export const MAX_RANGE_DAYS = 366;

export function orderTimeMs(order) {
  const ts = order?.createdAt;
  const seconds = Number(ts?.seconds ?? ts?._seconds);
  if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
  if (typeof ts?.toMillis === 'function') return ts.toMillis();
  return 0;
}

function compact(value) {
  return String(value ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

export function queryTokens(query) {
  return String(query ?? '').toLowerCase().split(/\s+/).map((t) => t.trim()).filter(Boolean);
}

export function itemMatchesQuery(item, tokens) {
  if (!tokens.length) return true;
  const text = `${item?.name ?? ''} ${item?.brand ?? ''} ${item?.id ?? ''}`.toLowerCase();
  const flat = compact(text);
  return tokens.every((token) => text.includes(token) || (compact(token) && flat.includes(compact(token))));
}

function orderNumberMatches(order, tokens) {
  if (tokens.length !== 1) return false;
  const number = String(order?.orderNumber ?? '').trim();
  return Boolean(number) && number === tokens[0].replace(/^№/, '');
}

/**
 * Замовлення, що підходять під текст і статуси, та позиції, які збіглися (для підсвітки).
 * Усі слова запиту мають бути в одній позиції. Одне слово-число може бути номером замовлення.
 */
export function filterOrders(orders, { query = '', statuses = null } = {}) {
  const tokens = queryTokens(query);
  const statusSet = statuses && statuses.size ? statuses : null;
  const result = [];
  (orders || []).forEach((order) => {
    if (statusSet && !statusSet.has(order.status)) return;
    if (!tokens.length) {
      result.push({ order, matched: [] });
      return;
    }
    const items = Array.isArray(order.items) ? order.items : [];
    const matched = items.filter((item) => itemMatchesQuery(item, tokens));
    if (matched.length || orderNumberMatches(order, tokens)) result.push({ order, matched });
  });
  return result;
}

export function statusFacets(orders, { selected = null } = {}) {
  const counts = new Map();
  (orders || []).forEach((order) => {
    if (!order?.status) return;
    counts.set(order.status, (counts.get(order.status) || 0) + 1);
  });
  const picked = selected || new Set();
  picked.forEach((status) => { if (!counts.has(status)) counts.set(status, 0); });
  return [...counts.entries()]
    .map(([status, count]) => ({ status, count, active: picked.has(status) }))
    .sort((a, b) => b.count - a.count || a.status.localeCompare(b.status, 'uk'));
}

function parseLocalDate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value || ''));
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const date = new Date(y, m - 1, d);
  return date.getFullYear() === y && date.getMonth() === m - 1 && date.getDate() === d ? date : null;
}

/** Межі періоду в мс: від початку дня «від» до кінця дня «до» (за місцевим часом). */
export function rangeFromDates(from, to) {
  const start = parseLocalDate(from);
  const end = parseLocalDate(to);
  if (!start || !end) return { error: 'Оберіть дату початку і кінця періоду.' };
  if (start > end) return { error: 'Дата початку має бути не пізніше дати кінця.' };
  const fromMs = start.getTime();
  const toMs = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59, 999).getTime();
  if ((toMs - fromMs) / 86400000 > MAX_RANGE_DAYS) return { error: 'Звузьте період: не більше 12 місяців за один пошук.' };
  return { fromMs, toMs };
}

export function dateInputValue(date) {
  const d = date instanceof Date ? date : new Date(date);
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Швидкі періоди для календаря: [від, до] у форматі YYYY-MM-DD. */
export function presetRange(kind, now = new Date()) {
  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (kind === 'month') return [dateInputValue(new Date(end.getFullYear(), end.getMonth(), 1)), dateInputValue(end)];
  const months = kind === 'year' ? 12 : 3;
  const start = new Date(end.getFullYear(), end.getMonth() - months, end.getDate());
  return [dateInputValue(start), dateInputValue(end)];
}
