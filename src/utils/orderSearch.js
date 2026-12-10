// Пошук і фільтри по історії замовлень клієнта. Працює над уже завантаженими замовленнями.

export function orderTimeMs(order) {
  const ts = order?.createdAt;
  const seconds = Number(ts?.seconds ?? ts?._seconds);
  if (Number.isFinite(seconds) && seconds > 0) return seconds * 1000;
  if (typeof ts?.toMillis === 'function') return ts.toMillis();
  return 0;
}

export function brandKey(value) {
  return String(value ?? '').replace(/[\s\u00A0]+/g, ' ').trim().toLowerCase();
}

function compact(value) {
  return String(value ?? '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
}

export function queryTokens(query) {
  return String(query ?? '').toLowerCase().split(/\s+/).map((t) => t.trim()).filter(Boolean);
}

function itemHaystack(item) {
  const text = `${item?.name ?? ''} ${item?.brand ?? ''} ${item?.id ?? ''}`.toLowerCase();
  return { text, flat: compact(text) };
}

export function itemMatchesQuery(item, tokens) {
  if (!tokens.length) return true;
  const { text, flat } = itemHaystack(item);
  return tokens.every((token) => text.includes(token) || (compact(token) && flat.includes(compact(token))));
}

function orderNumberMatches(order, tokens) {
  if (tokens.length !== 1) return false;
  const number = String(order?.orderNumber ?? '').trim();
  return Boolean(number) && number === tokens[0].replace(/^№/, '');
}

/**
 * Повертає замовлення, що підходять, і позиції, які збіглися (для підсвітки).
 * Позиція збігається, якщо в ній є всі слова запиту і її бренд вибраний (коли бренди вибрані).
 */
export function filterOrders(orders, { query = '', brands = null, statuses = null, sinceMs = 0 } = {}) {
  const tokens = queryTokens(query);
  const brandSet = brands && brands.size ? brands : null;
  const statusSet = statuses && statuses.size ? statuses : null;
  const result = [];
  (orders || []).forEach((order) => {
    if (sinceMs && orderTimeMs(order) < sinceMs) return;
    if (statusSet && !statusSet.has(order.status)) return;
    const items = Array.isArray(order.items) ? order.items : [];
    if (!tokens.length && !brandSet) {
      result.push({ order, matched: [] });
      return;
    }
    const matched = items.filter((item) => (
      (!brandSet || brandSet.has(brandKey(item.brand))) && itemMatchesQuery(item, tokens)
    ));
    const byNumber = !brandSet && orderNumberMatches(order, tokens);
    if (matched.length || byNumber) result.push({ order, matched: byNumber && !matched.length ? [] : matched });
  });
  return result;
}

/** Бренди з кількістю замовлень. Вибір по брендах не враховується, щоб було видно, що дасть клік. */
export function brandFacets(orders, { query = '', statuses = null, sinceMs = 0, selected = null } = {}) {
  const base = filterOrders(orders, { query, statuses, sinceMs });
  const spellings = new Map();
  const counts = new Map();
  base.forEach(({ order }) => {
    const seen = new Set();
    (order.items || []).forEach((item) => {
      const key = brandKey(item.brand);
      if (!key) return;
      const tokens = queryTokens(query);
      if (tokens.length && !itemMatchesQuery(item, tokens)) return;
      const names = spellings.get(key) || new Map();
      const name = String(item.brand).replace(/[\s\u00A0]+/g, ' ').trim();
      names.set(name, (names.get(name) || 0) + 1);
      spellings.set(key, names);
      if (!seen.has(key)) {
        seen.add(key);
        counts.set(key, (counts.get(key) || 0) + 1);
      }
    });
  });
  const picked = selected || new Set();
  picked.forEach((key) => { if (!counts.has(key)) counts.set(key, 0); });
  return [...counts.entries()]
    .map(([key, count]) => {
      const names = spellings.get(key);
      const name = names
        ? [...names.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]
        : key;
      return { key, name, count, active: picked.has(key) };
    })
    .sort((a, b) => a.name.localeCompare(b.name, 'uk'));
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

export function periodStartMs(months, now = Date.now()) {
  const n = Number(months);
  if (!Number.isFinite(n) || n <= 0) return 0;
  const date = new Date(now);
  date.setMonth(date.getMonth() - n);
  return date.getTime();
}
