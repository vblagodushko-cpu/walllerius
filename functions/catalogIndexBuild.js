// Збірка компактного індексу для розширеного пошуку (вкладка СКЛАД запасного порталу).
// Лише товари з майстер-карткою; параметри беруться з картки, наявність — з offers товару.

const WAREHOUSE_SUPPLIER = "Мій склад";
const INDEX_VERSION = 1;
// Біти як у фільтрі offers ProductCatalog: «Партнери» вимкнено — лише Мій склад, «Наявні» — лише залишок > 0.
const FLAG_OWN = 1;
const FLAG_PARTNER = 2;
const FLAG_OWN_OFFER = 4;
const FLAG_PARTNER_OFFER = 8;

function brandGroupKey(value) {
  return String(value ?? "").replace(/[\s\u00A0]+/g, " ").trim().toLowerCase();
}

function cleanText(value) {
  return String(value ?? "").replace(/[\s\u00A0]+/g, " ").trim();
}

/** Написання, яке найчастіше трапляється серед варіантів, що різняться регістром чи пробілами. */
function preferredSpelling(values) {
  const spellings = new Map();
  values.forEach((raw) => {
    const key = brandGroupKey(raw);
    if (!key) return;
    const name = cleanText(raw);
    const counts = spellings.get(key) || new Map();
    counts.set(name, (counts.get(name) || 0) + 1);
    spellings.set(key, counts);
  });
  const chosen = new Map([...spellings.entries()].map(([key, counts]) => [
    key,
    [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
  ]));
  return (raw) => chosen.get(brandGroupKey(raw)) || cleanText(raw);
}

function searchText(card) {
  return cleanText([card?.correctName, card?.id, ...(Array.isArray(card?.synonyms) ? card.synonyms : [])].filter(Boolean).join(" ")).toLowerCase();
}

function stockFlags(product) {
  let flags = 0;
  (Array.isArray(product?.offers) ? product.offers : []).forEach((offer) => {
    const own = offer?.supplier === WAREHOUSE_SUPPLIER;
    flags |= own ? FLAG_OWN_OFFER : FLAG_PARTNER_OFFER;
    const stock = Number(offer?.stock);
    if (!Number.isFinite(stock) || stock <= 0) return;
    if (own) {
      const reserved = Number(product?.warehouseReserved) || 0;
      if (stock - reserved > 0) flags |= FLAG_OWN;
    } else {
      flags |= FLAG_PARTNER;
    }
  });
  return flags;
}

/** Артикули карток (основний і синоніми) для дочитування товарів через where id in. */
function cardArticles(cards, normalizeArticle) {
  const set = new Set();
  (Array.isArray(cards) ? cards : []).forEach((card) => {
    [card?.id, ...(Array.isArray(card?.synonyms) ? card.synonyms : [])].forEach((article) => {
      const key = normalizeArticle(article);
      if (key) set.add(key);
    });
  });
  return [...set];
}

function cardLookup(cards, normalizeArticle, normalizeBrandKey) {
  const byKey = new Map();
  (Array.isArray(cards) ? cards : []).forEach((card) => {
    const brandKey = normalizeBrandKey(card?.brand);
    if (!brandKey) return;
    const main = normalizeArticle(card?.id);
    if (main) byKey.set(`${brandKey}__${main}`, card);
    (Array.isArray(card?.synonyms) ? card.synonyms : []).forEach((syn) => {
      const key = `${brandKey}__${normalizeArticle(syn)}`;
      if (normalizeArticle(syn) && !byKey.has(key)) byKey.set(key, card);
    });
  });
  return byKey;
}

/**
 * rows: [docId, brandIndex, categoryIndexes[], pack, viscosityTagIndexes[], toleranceTagIndexes[], flags, searchText]
 * searchText — назва з картки, артикул і синоніми малими літерами (для текстового фільтра в підборі).
 * Firestore не тримає масиви в масивах, тому rows у документі лежать JSON-рядком.
 */
function buildCatalogIndex(cards, products, { normalizeArticle, normalizeBrandKey }) {
  const byKey = cardLookup(cards, normalizeArticle, normalizeBrandKey);
  const entries = [];
  const seenDocs = new Set();
  (Array.isArray(products) ? products : []).forEach((product) => {
    const docId = String(product?.docId || "");
    if (!docId || seenDocs.has(docId)) return;
    const card = byKey.get(`${normalizeBrandKey(product?.brand)}__${normalizeArticle(product?.id)}`);
    if (!card) return;
    seenDocs.add(docId);
    entries.push({ docId, card, product });
  });

  const brandName = preferredSpelling(entries.map(({ card }) => card.brand));
  const categoryName = preferredSpelling(entries.flatMap(({ card }) => (Array.isArray(card.categories) ? card.categories : [])));

  entries.sort((a, b) =>
    brandName(a.card.brand).localeCompare(brandName(b.card.brand), "uk")
    || cleanText(a.card.correctName || a.product.name).localeCompare(cleanText(b.card.correctName || b.product.name), "uk")
  );

  const brands = [];
  const categories = [];
  const tags = [];
  const indexOf = (list, value) => {
    let index = list.indexOf(value);
    if (index < 0) {
      list.push(value);
      index = list.length - 1;
    }
    return index;
  };

  const rows = entries.map(({ docId, card, product }) => {
    const categoryIds = [...new Set((Array.isArray(card.categories) ? card.categories : [])
      .filter((name) => brandGroupKey(name))
      .map((name) => indexOf(categories, categoryName(name))))];
    const tagIds = (list) => [...new Set((Array.isArray(list) ? list : [])
      .map((tag) => String(tag || "").trim().toUpperCase())
      .filter((tag) => tag.indexOf(":") > 0))]
      .map((tag) => indexOf(tags, tag));
    return [
      docId,
      indexOf(brands, brandName(card.brand)),
      categoryIds,
      cleanText(card.pack),
      tagIds(card.viscosityTags),
      tagIds(card.toleranceTags),
      stockFlags(product),
      searchText(card),
    ];
  });

  return { version: INDEX_VERSION, brands, categories, tags, rows };
}

module.exports = {
  FLAG_OWN,
  FLAG_PARTNER,
  FLAG_OWN_OFFER,
  FLAG_PARTNER_OFFER,
  INDEX_VERSION,
  WAREHOUSE_SUPPLIER,
  buildCatalogIndex,
  cardArticles,
  stockFlags,
};
