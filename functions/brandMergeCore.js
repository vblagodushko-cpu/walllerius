/** Чиста логіка об'єднання брендів без звернень до Firestore (тестується окремо). */

const normKey = (v) => String(v ?? "").replace(/[\s\u00A0]+/g, " ").trim().toLowerCase();

/** ID документа кешу брендів: той самий, що раніше будувала перебудова кешу. */
function brandCacheDocId(name) {
  return normKey(name)
    .replace(/\//g, "-")
    .replace(/[.#$\[\]]/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 150);
}

/**
 * Розподіляє товари старих брендів на ті, що переїжджають, і ті, що конфліктують
 * (під канонічним брендом уже є картка з таким самим нормалізованим артикулом).
 * Конфліктні лишаються на місці: їх не можна злити без втрати даних.
 */
function planBrandMove({ canonicalArticles, olds, normalizeArticle }) {
  const taken = new Set(canonicalArticles);
  const moves = [];
  const conflicts = [];
  for (const group of olds) {
    for (const item of group.items) {
      const art = normalizeArticle(item.id);
      if (art && taken.has(art)) {
        conflicts.push({ brand: group.brand, docId: item.docId, id: item.id });
        continue;
      }
      if (art) taken.add(art);
      moves.push({ brand: group.brand, docId: item.docId, id: item.id });
    }
  }
  return { moves, conflicts };
}

/** Замінює старі бренди на канонічний у правилах цін клієнта; уже наявне канонічне правило важливіше за старе. */
function remapPricingRules(rules, oldKeys, canonical) {
  if (!Array.isArray(rules)) return { rules, moved: 0, dropped: 0 };
  const isOld = (r) => r && (r.type === "brand" || r.type === "product")
    && oldKeys.has(normKey(r.brand)) && r.brand !== canonical;
  const sig = (r) => [r.type, normKey(r.brand), r.id ?? "", r.supplier ?? ""].join("|");

  const seen = new Set(rules.filter((r) => r && !isOld(r)).map(sig));
  const out = [];
  let moved = 0;
  let dropped = 0;
  for (const rule of rules) {
    if (!isOld(rule)) {
      out.push(rule);
      continue;
    }
    const next = { ...rule, brand: canonical };
    if (seen.has(sig(next))) {
      dropped++;
      continue;
    }
    seen.add(sig(next));
    out.push(next);
    moved++;
  }
  return { rules: out, moved, dropped };
}

/** Заміна старих назв брендів у списку (бренд-папки): без дублікатів, порядок зберігається. */
function remapBrandList(list, oldKeys, canonical) {
  if (!Array.isArray(list)) return { list, changed: false };
  const out = [];
  const seen = new Set();
  let changed = false;
  for (const name of list) {
    const key = normKey(name);
    const next = oldKeys.has(key) && name !== canonical ? canonical : name;
    if (next !== name) changed = true;
    const nextKey = normKey(next);
    if (seen.has(nextKey)) {
      changed = true;
      continue;
    }
    seen.add(nextKey);
    out.push(next);
  }
  return { list: out, changed };
}

/**
 * Рядки кешу брендів. Бренди, що є синонімами (old -> canonical), групуються під канонічною назвою.
 * Якщо синоніма немає, показується найчастіший варіант написання.
 * variantCounts: Map<рядок бренду з товарів, кількість>.
 */
function buildBrandCacheRows(variantCounts, synonyms) {
  const groups = new Map();
  for (const [raw, count] of variantCounts.entries()) {
    const display = String(raw || "").replace(/\s{2,}/g, " ").trim();
    if (!display) continue;
    const syn = synonyms.get(normKey(display));
    const label = syn ? String(syn).trim() : display;
    const key = normKey(label);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, { forced: null, variants: new Map() });
    const group = groups.get(key);
    if (syn) group.forced = label;
    group.variants.set(display, (group.variants.get(display) || 0) + count);
  }

  const rows = [];
  for (const group of groups.values()) {
    const entries = [...group.variants.entries()].sort((a, b) => b[1] - a[1] || String(a[0]).localeCompare(String(b[0])));
    const canonical = group.forced || entries[0][0];
    rows.push({
      name: canonical,
      canonical,
      variants: entries.map(([name]) => name).sort(),
      productCount: entries.reduce((sum, [, n]) => sum + n, 0),
    });
  }
  return rows;
}

module.exports = {
  normKey,
  brandCacheDocId,
  planBrandMove,
  remapPricingRules,
  remapBrandList,
  buildBrandCacheRows,
};
