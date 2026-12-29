// functions/warehouse.js — Warehouse price list URL management
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");
const storage = admin.storage();
const {
  db, APP_ID, FieldValue, isAdminReq
} = require("./shared");
const {
  VALID_PRICE_TYPES,
  getWarehouseProducts,
  loadClientPricingContext,
  generateCsvFromProducts,
  savePublicCsv,
  newPriceListToken,
  refreshActiveWarehousePriceLists,
  catchUpWarehousePriceLists,
} = require("./warehousePriceList");

const REGION = process.env.FUNCTION_REGION || "europe-central2";

/**
 * generateWarehousePriceListUrl - згенерувати URL для прайс-листу складу
 */
exports.generateWarehousePriceListUrl = onCall({ region: REGION, cors: true }, async (request) => {
  if (!isAdminReq(request)) throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");

  const { priceType, clientCode } = request.data || {};

  if (!priceType && !clientCode) {
    throw new HttpsError("invalid-argument", "Потрібен priceType або clientCode.");
  }

  if (priceType && clientCode) {
    throw new HttpsError("invalid-argument", "Можна вказати тільки priceType або clientCode, не обидва.");
  }

  if (priceType && !VALID_PRICE_TYPES.includes(priceType)) {
    throw new HttpsError("invalid-argument", "Некоректний priceType.");
  }

  let clientContext = null;
  if (clientCode) {
    if (typeof clientCode !== "string" || clientCode.trim().length > 128) {
      throw new HttpsError("invalid-argument", "Некоректний clientCode.");
    }
    clientContext = await loadClientPricingContext(clientCode);
    if (!clientContext) {
      throw new HttpsError("not-found", `Клієнт з кодом "${clientCode.trim()}" не знайдено.`);
    }
  }

  const token = newPriceListToken();
  const fileName = `warehouse_price_list_${token}.csv`;

  const products = await getWarehouseProducts();
  const csvContent = await generateCsvFromProducts(products, priceType, clientCode, clientContext);

  const bucket = storage.bucket();
  const file = bucket.file(fileName);

  await savePublicCsv(file, csvContent);

  const publicUrl = `https://storage.googleapis.com/${bucket.name}/${fileName}`;

  const urlData = {
    token,
    url: publicUrl,
    filePath: fileName,
    isActive: true,
    createdAt: FieldValue.serverTimestamp(),
    lastUpdated: FieldValue.serverTimestamp(),
  };

  if (priceType) {
    urlData.priceType = priceType;
  } else {
    urlData.clientCode = String(clientCode).trim();
  }

  await db.collection(`/artifacts/${APP_ID}/public/data/warehousePriceListUrls`).add(urlData);

  logger.info(`Warehouse price list URL generated: ${publicUrl} (${priceType || `client: ${clientCode}`})`);

  return { success: true, url: publicUrl, token };
});

/**
 * deleteWarehousePriceListUrl - видалити URL прайс-листу складу
 */
exports.deleteWarehousePriceListUrl = onCall({ region: REGION, cors: true }, async (request) => {
  if (!isAdminReq(request)) throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");

  const { token } = request.data || {};

  if (!token || typeof token !== "string") {
    throw new HttpsError("invalid-argument", "Потрібен token.");
  }

  const urlsCol = db.collection(`/artifacts/${APP_ID}/public/data/warehousePriceListUrls`);
  const snap = await urlsCol.where("token", "==", token).limit(1).get();

  if (snap.empty) {
    throw new HttpsError("not-found", "URL з таким токеном не знайдено.");
  }

  const docData = snap.docs[0].data();
  const filePath = docData.filePath;

  if (filePath) {
    try {
      const bucket = storage.bucket();
      const file = bucket.file(filePath);
      await file.delete();
    } catch (e) {
      logger.warn(`Failed to delete file ${filePath}:`, e);
    }
  }

  await snap.docs[0].ref.delete();

  logger.info(`Warehouse price list URL deleted: ${token}`);

  return { success: true, message: "URL видалено." };
});

/**
 * updateWarehousePriceList - оновити прайс-лист складу (scheduled, щодня 06:00)
 */
exports.updateWarehousePriceList = onSchedule(
  {
    region: REGION,
    schedule: "0 6 * * *",
    timeZone: "Europe/Kyiv",
    timeoutSeconds: 300,
    memory: "512MiB",
  },
  async () => {
    try {
      const result = await refreshActiveWarehousePriceLists({ reason: "daily" });
      logger.info("updateWarehousePriceList finished", result);
    } catch (e) {
      logger.error("Error in updateWarehousePriceList:", e);
    }
  }
);

/**
 * warehousePriceListCatchup - якщо склад уже змінив ціни, оновити стабільні URL.
 * Раз на 5 хвилин читає лише прапорець dirty; повний каталог читається лише коли є зміни.
 */
exports.warehousePriceListCatchup = onSchedule(
  {
    region: REGION,
    schedule: "*/5 * * * *",
    timeZone: "Europe/Kyiv",
    timeoutSeconds: 300,
    memory: "512MiB",
    maxInstances: 1,
  },
  async () => {
    try {
      const result = await catchUpWarehousePriceLists();
      if (!result.skipped) {
        logger.info("warehousePriceListCatchup finished", result);
      }
    } catch (e) {
      logger.error("Error in warehousePriceListCatchup:", e);
    }
  }
);
