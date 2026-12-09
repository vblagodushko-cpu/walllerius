// functions/catalogIndex.js
// Індекс розширеного пошуку: один документ /public/meta/catalogIndex/current,
// клієнт читає його раз за сесію і рахує фільтри та лічильники у браузері.
const { onCall } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const logger = require("firebase-functions/logger");
const {
  db, APP_ID, FieldValue, isAdminReq, normalizeArticle, normalizeBrandKey,
  listProductMasterCards, clearMasterDataCache,
} = require("./shared");
const { buildCatalogIndex, cardArticles } = require("./catalogIndexBuild");

const REGION = process.env.FUNCTION_REGION || "europe-central2";
const IN_LIMIT = 30;
const PARALLEL_QUERIES = 8;

function indexRef() {
  return db.doc(`/artifacts/${APP_ID}/public/meta/catalogIndex/current`);
}

async function productsForArticles(articles) {
  const col = db.collection(`/artifacts/${APP_ID}/public/data/products`);
  const chunks = [];
  for (let i = 0; i < articles.length; i += IN_LIMIT) chunks.push(articles.slice(i, i + IN_LIMIT));
  const products = [];
  for (let i = 0; i < chunks.length; i += PARALLEL_QUERIES) {
    const snaps = await Promise.all(chunks.slice(i, i + PARALLEL_QUERIES).map((ids) =>
      col.where("id", "in", ids).select("id", "brand", "offers", "warehouseReserved", "name").get()
    ));
    snaps.forEach((snap) => snap.docs.forEach((doc) => products.push({ docId: doc.id, ...doc.data() })));
  }
  return products;
}

async function rebuildCatalogIndexDoc() {
  const started = Date.now();
  clearMasterDataCache();
  const cards = await listProductMasterCards();
  const articles = cardArticles(cards, normalizeArticle);
  const products = await productsForArticles(articles);
  const index = buildCatalogIndex(cards, products, { normalizeArticle, normalizeBrandKey });
  const rows = JSON.stringify(index.rows);
  await indexRef().set({
    version: index.version,
    brands: index.brands,
    categories: index.categories,
    tags: index.tags,
    rows,
    count: index.rows.length,
    builtAt: Date.now(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  const stats = {
    cards: cards.length,
    articles: articles.length,
    productsRead: products.length,
    rows: index.rows.length,
    brands: index.brands.length,
    bytes: rows.length,
    ms: Date.now() - started,
  };
  logger.info("catalogIndex rebuilt", stats);
  return stats;
}

exports.rebuildCatalogIndex = onCall({ region: REGION, cors: true, timeoutSeconds: 300, memory: "512MiB" }, async (request) => {
  isAdminReq(request);
  const stats = await rebuildCatalogIndexDoc();
  return { ok: true, ...stats };
});

exports.catalogIndexScheduler = onSchedule(
  {
    region: REGION,
    schedule: "30 8-18/2 * * *",
    timeZone: "Europe/Kyiv",
    maxInstances: 1,
    timeoutSeconds: 300,
    memory: "512MiB",
  },
  async () => {
    try {
      await rebuildCatalogIndexDoc();
    } catch (e) {
      logger.error("catalogIndexScheduler failed", { error: e.message });
    }
  }
);
