/**
 * Прайс клієнта у бланку Excel: склад, його ціна, курс на момент скачування.
 */
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const { db, APP_ID } = require("./shared");
const { rowsFromProducts, buildClientPriceWorkbook, kyivStamp } = require("./clientPriceSheet");

const REGION = process.env.FUNCTION_REGION || "europe-central2";
const CACHE_MS = 2 * 60 * 1000;
const VALID_PRICE_TYPES = ["роздріб", "ціна 1", "ціна 2", "ціна 3", "ціна опт"];

let warehouseCache = { at: 0, products: null };

function normalizeClientRules(data) {
  if (!data) return null;
  let globalAdjustment = 0;
  if (data.globalAdjustment !== undefined) {
    globalAdjustment = Number(data.globalAdjustment || 0);
  } else {
    globalAdjustment = Number(data.globalMarkup || 0) - Number(data.globalDiscount || 0);
  }
  const rules = Array.isArray(data.rules)
    ? data.rules.map((rule) => {
        if (rule.adjustment !== undefined) return rule;
        return { ...rule, adjustment: Number(rule.markup || 0) - Number(rule.discount || 0) };
      })
    : [];
  return { globalAdjustment, rules };
}

async function loadWarehouseProducts() {
  if (warehouseCache.products && Date.now() - warehouseCache.at < CACHE_MS) {
    return warehouseCache.products;
  }
  const productsCol = db.collection(`/artifacts/${APP_ID}/public/data/products`);
  const snapshot = await productsCol
    .where("ukrSkladId", ">", "")
    .select("brand", "id", "name", "offers", "warehouseReserved")
    .get();
  const products = snapshot.docs.map((docSnap) => docSnap.data() || {});
  warehouseCache = { at: Date.now(), products };
  logger.info("client price warehouse read", { docs: snapshot.size });
  return products;
}

exports.downloadClientPriceList = onCall(
  {
    region: REGION,
    cors: true,
    timeoutSeconds: 120,
    memory: "512MiB",
  },
  async (request) => {
    const uid = request.auth?.uid;
    if (!uid) throw new HttpsError("unauthenticated", "Потрібна авторизація.");

    const clientSnap = await db.doc(`/artifacts/${APP_ID}/public/data/clients/${uid}`).get();
    if (!clientSnap.exists) {
      throw new HttpsError("permission-denied", "Прайс доступний лише клієнту порталу.");
    }

    const fromProfile = clientSnap.data()?.priceType;
    const priceType = VALID_PRICE_TYPES.includes(fromProfile) ? fromProfile : "роздріб";

    const [rulesSnap, rateSnap] = await Promise.all([
      db.doc(`/artifacts/${APP_ID}/public/data/clientPricingRules/${uid}`).get(),
      db.doc(`/artifacts/${APP_ID}/public/meta/currencyRates/uahToEur`).get(),
    ]);

    const rate = Number(rateSnap.exists ? rateSnap.data()?.rate : 0);
    if (!rate || rate <= 0) {
      throw new HttpsError("failed-precondition", "Курс гривні ще не налаштовано.");
    }

    const products = await loadWarehouseProducts();
    const rows = rowsFromProducts(products, {
      priceType,
      rules: rulesSnap.exists ? normalizeClientRules(rulesSnap.data()) : null,
      rate,
    });
    const stamp = kyivStamp();
    const { buffer, fileName } = await buildClientPriceWorkbook(rows, { formedOn: stamp });

    logger.info("client price list", { uid, priceType, rows: rows.length, rate });

    return {
      fileName,
      count: rows.length,
      rate,
      priceType,
      base64: Buffer.from(buffer).toString("base64"),
    };
  }
);
