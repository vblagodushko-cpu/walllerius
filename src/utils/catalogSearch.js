// Розширений пошук по параметрах (вкладка СКЛАД запасного порталу).
// Індекс приходить одним документом /public/meta/catalogIndex/current, усе інше рахується в браузері.
// Логіка: бренд, в’язкість і фасовка — АБО всередині блоку; допуски — І; блоки між собою — І.
// Лічильник значення не враховує вибір у власному блоці, тож показує, скільки буде після кліку.

import { PACK_BUCKETS, packMatchesBucket } from "./packFilter.js";
import { BRAND_ORDER, TOLERANCE_SYSTEMS, buildToleranceTag, expandToleranceFilterTag, toleranceFilterChoices } from "./tolerances.js";
import { VISCOSITY_SYSTEMS } from "./viscosities.js";
import { toleranceFilterChipLabel, viscosityFilterChipLabel } from "./catalogFilters.js";

export const INDEX_VERSION = 1;
export const FLAG_OWN = 1;
export const FLAG_PARTNER = 2;
export const FLAG_OWN_OFFER = 4;
export const FLAG_PARTNER_OFFER = 8;

export const EMPTY_STOCK_SEARCH = Object.freeze({
  category: "",
  brands: [],
  viscosity: [],
  packs: [],
  tolerances: [],
  text: "",
});

function upper(value) {
  return String(value || "").trim().toUpperCase();
}

function compactText(value) {
  return String(value ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "");
}

export function textTokens(value) {
  return String(value ?? "").toLowerCase().split(/\s+/).filter(Boolean);
}

/** Усі слова мають бути в назві/артикулі картки; артикул без урахування роздільників (p999g12 → P999-G12). */
function itemMatchesText(item, tokens) {
  return tokens.every((token) => {
    if (item.text.includes(token)) return true;
    const flat = compactText(token);
    return flat.length >= 3 && item.flat.includes(flat);
  });
}

function systemOf(tag) {
  const index = tag.indexOf(":");
  return index > 0 ? tag.slice(0, index) : "";
}

/** null — документ порожній або іншої версії. */
export function decodeCatalogIndex(data) {
  if (!data || Number(data.version) !== INDEX_VERSION) return null;
  let rows;
  try {
    rows = typeof data.rows === "string" ? JSON.parse(data.rows) : data.rows;
  } catch {
    return null;
  }
  if (!Array.isArray(rows)) return null;
  const brands = Array.isArray(data.brands) ? data.brands.map(String) : [];
  const categories = Array.isArray(data.categories) ? data.categories.map(String) : [];
  const tags = Array.isArray(data.tags) ? data.tags.map(upper) : [];
  const tagsOf = (ids) => (Array.isArray(ids) ? ids : []).map((id) => tags[id]).filter(Boolean);

  const presentViscosity = new Set();
  const presentTolerance = new Set();
  const presentPacks = new Set();
  let hasText = false;
  const items = rows
    .filter((row) => Array.isArray(row) && row[0])
    .map((row) => {
      const pack = String(row[3] || "");
      const item = {
        docId: String(row[0]),
        brand: Number(row[1]),
        categories: Array.isArray(row[2]) ? row[2].map(Number) : [],
        packBuckets: PACK_BUCKETS.filter((bucket) => packMatchesBucket(pack, bucket.id)).map((bucket) => bucket.id),
        viscosity: tagsOf(row[4]),
        tolerances: new Set(tagsOf(row[5])),
        flags: Number(row[6]) || 0,
        text: `${brands[Number(row[1])] || ""} ${row[7] || ""}`.toLowerCase(),
      };
      item.flat = compactText(item.text);
      if (row[7]) hasText = true;
      item.viscosity.forEach((tag) => presentViscosity.add(tag));
      item.tolerances.forEach((tag) => presentTolerance.add(tag));
      item.packBuckets.forEach((id) => presentPacks.add(id));
      return item;
    });

  return {
    builtAt: Number(data.builtAt) || 0,
    brands,
    categories,
    items,
    presentViscosity,
    presentTolerance,
    presentPacks,
    hasText,
  };
}

export function normalizeStockSearch(value) {
  const sel = { ...EMPTY_STOCK_SEARCH, ...(value || {}) };
  const list = (items, map = (x) => String(x || "")) => [...new Set((Array.isArray(items) ? items : []).map(map).filter(Boolean))];
  return {
    category: String(sel.category || ""),
    brands: list(sel.brands),
    viscosity: list(sel.viscosity, upper),
    packs: list(sel.packs),
    tolerances: list(sel.tolerances, upper),
    text: String(sel.text || "").replace(/\s+/g, " ").trim(),
  };
}

export function stockSearchCount(value) {
  const sel = normalizeStockSearch(value);
  return (sel.category ? 1 : 0) + (sel.text ? 1 : 0) + sel.brands.length + sel.viscosity.length + sel.packs.length + sel.tolerances.length;
}

export function toggleValue(list, value) {
  const items = Array.isArray(list) ? list : [];
  return items.includes(value) ? items.filter((item) => item !== value) : [...items, value];
}

function inc(map, key) {
  map.set(key, (map.get(key) || 0) + 1);
}

function sortedToleranceSystems(systems) {
  const rank = (id) => {
    const index = BRAND_ORDER.indexOf(id);
    return index < 0 ? BRAND_ORDER.length : index;
  };
  return [...systems].sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
}

/** Та сама видимість, що у filterAndSortOffers: без «Партнери» — лише Мій склад, «Наявні» — лише залишок. */
export function stockItemVisible(flags, { inStockOnly = false, withPartners = false } = {}) {
  if (inStockOnly) return Boolean(flags & (withPartners ? FLAG_OWN | FLAG_PARTNER : FLAG_OWN));
  return Boolean(flags & (withPartners ? FLAG_OWN_OFFER | FLAG_PARTNER_OFFER : FLAG_OWN_OFFER));
}

/**
 * docIds — у порядку індексу (бренд, назва). Фасети містять лише значення, що є в асортименті;
 * count 0 означає «у поточному виборі нічого» — такі показуємо сірими, а не ховаємо.
 */
export function searchStockIndex(index, selection, visibility = {}) {
  const empty = { docIds: [], total: 0, categories: [], brands: [], viscosity: [], packs: [], tolerances: [] };
  if (!index) return empty;
  const sel = normalizeStockSearch(selection);
  const categoryId = sel.category ? index.categories.indexOf(sel.category) : -1;
  const brandIds = new Set(sel.brands.map((name) => index.brands.indexOf(name)).filter((id) => id >= 0));
  const viscosity = new Set(sel.viscosity);
  const packs = new Set(sel.packs);
  const tolerances = sel.tolerances.map((tag) => expandToleranceFilterTag(tag)).filter((codes) => codes.length);
  const tokens = textTokens(sel.text);

  const counts = { category: new Map(), brand: new Map(), viscosity: new Map(), pack: new Map() };
  const matched = [];

  index.items.forEach((item) => {
    if (!stockItemVisible(item.flags, visibility)) return;
    if (tokens.length && !itemMatchesText(item, tokens)) return;
    if (!tolerances.every((codes) => codes.some((code) => item.tolerances.has(code)))) return;
    const c = !sel.category || item.categories.includes(categoryId);
    const b = !brandIds.size || brandIds.has(item.brand);
    const v = !viscosity.size || item.viscosity.some((tag) => viscosity.has(tag));
    const p = !packs.size || item.packBuckets.some((id) => packs.has(id));
    if (b && v && p) item.categories.forEach((id) => inc(counts.category, id));
    if (c && v && p) inc(counts.brand, item.brand);
    if (c && b && p) item.viscosity.forEach((tag) => inc(counts.viscosity, tag));
    if (c && b && v) item.packBuckets.forEach((id) => inc(counts.pack, id));
    if (c && b && v && p) matched.push(item);
  });

  const categories = index.categories
    .map((name, id) => ({ name, count: counts.category.get(id) || 0, active: name === sel.category }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, "uk"));

  const brands = index.brands
    .map((name, id) => ({ name, count: counts.brand.get(id) || 0, active: brandIds.has(id) }))
    .sort((a, b) => a.name.localeCompare(b.name, "uk"));

  const viscosityFacet = [];
  Object.keys(VISCOSITY_SYSTEMS).forEach((system) => {
    VISCOSITY_SYSTEMS[system].options.forEach((code) => {
      const tag = `${system}:${upper(code)}`;
      if (!index.presentViscosity.has(tag)) return;
      viscosityFacet.push({ tag, label: viscosityFilterChipLabel(tag), count: counts.viscosity.get(tag) || 0, active: viscosity.has(tag) });
    });
  });
  index.presentViscosity.forEach((tag) => {
    if (viscosityFacet.some((item) => item.tag === tag)) return;
    viscosityFacet.push({ tag, label: viscosityFilterChipLabel(tag), count: counts.viscosity.get(tag) || 0, active: viscosity.has(tag) });
  });

  const packFacet = PACK_BUCKETS
    .filter((bucket) => index.presentPacks.has(bucket.id))
    .map((bucket) => ({ id: bucket.id, label: bucket.label, title: bucket.title, count: counts.pack.get(bucket.id) || 0, active: packs.has(bucket.id) }));

  const selectedTolerances = new Set(sel.tolerances);
  const systems = new Set([...index.presentTolerance].map(systemOf).filter((id) => TOLERANCE_SYSTEMS[id]));
  const toleranceFacet = sortedToleranceSystems(systems)
    .map((system) => {
      const choices = toleranceFilterChoices(system, sel.category)
        .map((choice) => {
          const tag = buildToleranceTag(system, choice.id);
          const codes = expandToleranceFilterTag(tag);
          if (!codes.some((code) => index.presentTolerance.has(code))) return null;
          const count = matched.reduce((sum, item) => sum + (codes.some((code) => item.tolerances.has(code)) ? 1 : 0), 0);
          return { tag, label: choice.label, title: choice.title || "", group: choice.group || "", count, active: selectedTolerances.has(tag) };
        })
        .filter(Boolean);
      return { system, label: TOLERANCE_SYSTEMS[system]?.label || system, choices, count: choices.reduce((sum, item) => sum + (item.count ? 1 : 0), 0) };
    })
    .filter((group) => group.choices.length);

  return {
    docIds: matched.map((item) => item.docId),
    total: matched.length,
    categories,
    brands,
    viscosity: viscosityFacet,
    packs: packFacet,
    tolerances: toleranceFacet,
  };
}

/** Підписи вибраних значень для рядка чипів над результатами. */
export function stockSearchChips(value) {
  const sel = normalizeStockSearch(value);
  const pack = (id) => PACK_BUCKETS.find((bucket) => bucket.id === id)?.label || id;
  return [
    ...(sel.text ? [{ key: "text", label: `«${sel.text}»`, patch: { text: "" } }] : []),
    ...(sel.category ? [{ key: "category", label: sel.category, patch: { category: "" } }] : []),
    ...sel.brands.map((name) => ({ key: `b:${name}`, label: name, patch: { brands: sel.brands.filter((x) => x !== name) } })),
    ...sel.viscosity.map((tag) => ({ key: `v:${tag}`, label: viscosityFilterChipLabel(tag), patch: { viscosity: sel.viscosity.filter((x) => x !== tag) } })),
    ...sel.packs.map((id) => ({ key: `p:${id}`, label: `${pack(id)} л`, patch: { packs: sel.packs.filter((x) => x !== id) } })),
    ...sel.tolerances.map((tag) => ({ key: `t:${tag}`, label: toleranceFilterChipLabel(tag), patch: { tolerances: sel.tolerances.filter((x) => x !== tag) } })),
  ];
}
