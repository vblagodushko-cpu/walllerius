
/**
 * Project ROZA — Cloud Functions (entry, full)
 * Region: europe-central2
 * App ID: embryo-project
 *
 * Exports:
 *  - syncAdminClaim
 *  - placeOrderV2 (optimized: pricingRules cache + batch get)
 *  - test
 *  - deleteAllProducts
 *  - suggestProductEnrichment (AI master-data suggestions)
 *  - everything from: auth.js, suppliers.js, ukrsklad.js, settlements.js
 */

const { onCall, HttpsError } = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const admin = require("firebase-admin");

// ⚠️ ІНІЦІАЛІЗАЦІЯ ПЕРЕД ВСІМА require інших модулів (щоб shared.js, suppliers.js тощо могли використовувати getFirestore)
if (!admin.apps.length) admin.initializeApp();

const { getFirestore, FieldValue, Timestamp } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const DOCS_FOLDER_ID = process.env.DOCS_FOLDER_ID || "1ydQGtuQ4l5vHK0fbidGekKmsysWpBup_";

const db = getFirestore();
const auth = getAuth();

const REGION = process.env.FUNCTION_REGION || "europe-central2";
const APP_ID = process.env.APP_ID || "embryo-project";
if (!process.env.APP_ID) {
  logger.warn("APP_ID environment variable is not set. Using fallback 'embryo-project'. This should be set in production.");
}

// Rate limiting configuration
const RATE_LIMIT_CONFIG = {
  maxInstances: 100,
  concurrency: 80,
  minInstances: 0
};

// Rate limiting для публічних функцій (реєстрація, відновлення пароля)
const PUBLIC_RATE_LIMIT = {
  maxInstances: 10,
  concurrency: 5,
  minInstances: 0
};
const SETTLEMENTS_FOLDER_ID = "1ak0Ut14CDJSJB7Gy37k6EYs3HkigIk0C";

/* --------------------------- small helpers --------------------------- */
const str = (x, max = 400) => (x == null ? "" : String(x)).slice(0, max);

const path = require("path");
const Papa = require("papaparse");
const iconv = require("iconv-lite");
const { resolveDocClientCode } = require("./docClientCode");

function makeDocKey({ type, docNumber, clientCode, currency }) {
  return `${String(type).trim()}__${String(docNumber).trim().toUpperCase()}__${String(clientCode).trim()}__${String(currency).trim().toUpperCase()}`;
}

function parseFilename(name) {
  const base = path.basename(name || "");
  // Формат: type_docNumber_clientCode_currency.csv
  // Приклад: 12_223_471_EUR.csv
  // 12 - тип документу
  // 223 - номер документу
  // 471 - номер клієнта
  // EUR - валюта
  const m = base.match(/^(\d+)_([^_]+)_(\d+)_([A-Z]{3})\.csv$/i);
  if (!m) return null;
  return {
    type: Number(m[1]),
    docNumber: m[2],
    clientCode: m[3],
    currency: m[4].toUpperCase()
  };
}
async function mkDrive() {
  const { google } = require("googleapis");
  const gauth = new google.auth.GoogleAuth({ scopes: ["https://www.googleapis.com/auth/drive.readonly"] });
  return google.drive({ version: "v3", auth: await gauth.getClient() });
}
function parseCsvBuffer(buf) {
  let txt; try { txt = iconv.decode(buf, "cp1251"); } catch { /* ignore */ }
  if (!txt || txt.split("\n").length < 2) txt = buf.toString("utf8");
  let parsed = Papa.parse(txt, { header: true, skipEmptyLines: true, delimiter: ";" });
  if (parsed.meta?.fields?.length <= 1) parsed = Papa.parse(txt, { header: true, skipEmptyLines: true, delimiter: "," });
  const rows = (parsed.data || []).filter(Boolean);
  if (!rows.length) throw new Error("Документ порожній або не розпізнаний");
  return rows;
}



/* ------------------------------ exports ------------------------------ */
/**
 * syncAdminClaim — ensure current authed user has admin custom claim if whitelisted.
 * Allowlist sources:
 *  - Env: ADMIN_ALLOWLIST = "email1@example.com,email2@example.com"
 *  - Firestore: /artifacts/<APP_ID>/public/meta/adminAllowlist/<email>
 */
exports.syncAdminClaim = onCall({ region: REGION, cors: true }, async (request) => {
  if (!request.auth?.uid) throw new HttpsError("unauthenticated", "Потрібно увійти.");
  const record = await auth.getUser(request.auth.uid);
  const email = (record.email || "").toLowerCase();
  if (!email) throw new HttpsError("failed-precondition", "В акаунті нема email.");
  const envList = (process.env.ADMIN_ALLOWLIST || "")
    .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  let allowed = envList.includes(email);
  if (!allowed) {
    const ref = db.doc(`/artifacts/${APP_ID}/public/meta/adminAllowlist/${email}`);
    const snap = await ref.get();
    allowed = snap.exists;
  }
  if (!allowed) return { admin: false, reason: "not_in_allowlist" };
  const claims = record.customClaims || {};
  if (claims.admin === true) return { admin: true, already: true };
  await auth.setCustomUserClaims(record.uid, { ...claims, admin: true });
  await db.doc(`/artifacts/${APP_ID}/public/meta/adminAllowlist/${email}`).set(
    { uid: record.uid, updatedAt: FieldValue.serverTimestamp() },
    { merge: true }
  );
  return { admin: true };
});

/**
 * checkAdminStatus - перевірити статус адміністратора для email
 * Використовується для діагностики проблем з доступом
 */
exports.checkAdminStatus = onCall({ region: REGION, cors: true }, async (request) => {
  if (!request.auth?.token?.admin) {
    throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");
  }

  const { email } = request.data || {};
  if (!email) {
    throw new HttpsError("invalid-argument", "Email обов'язковий.");
  }
  
  const emailLower = String(email).trim().toLowerCase();
  const result = {
    email: emailLower,
    inEnvAllowlist: false,
    inFirestoreAllowlist: false,
    userExists: false,
    uid: null,
    hasAdminClaim: false,
    status: "unknown"
  };
  
  // Перевірка env allowlist
  const envList = (process.env.ADMIN_ALLOWLIST || "")
    .split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
  result.inEnvAllowlist = envList.includes(emailLower);
  
  // Перевірка Firestore allowlist
  const ref = db.doc(`/artifacts/${APP_ID}/public/meta/adminAllowlist/${emailLower}`);
  const snap = await ref.get();
  result.inFirestoreAllowlist = snap.exists;
  if (snap.exists) {
    const data = snap.data();
    result.uid = data.uid || null;
  }
  
  // Перевірка чи існує користувач в Firebase Auth
  try {
    const userRecord = await auth.getUserByEmail(emailLower);
    result.userExists = true;
    result.uid = userRecord.uid;
    
    // Перевірка custom claims
    const claims = userRecord.customClaims || {};
    result.hasAdminClaim = claims.admin === true;
  } catch (e) {
    if (e.code === "auth/user-not-found") {
      result.userExists = false;
    } else {
      result.error = e.message;
    }
  }
  
  // Визначення статусу
  if (!result.userExists) {
    result.status = "user_not_found";
    result.message = "Користувач не існує в Firebase Authentication. Потрібно створити користувача.";
  } else if (!result.inEnvAllowlist && !result.inFirestoreAllowlist) {
    result.status = "not_in_allowlist";
    result.message = "Email не в списку адміністраторів. Потрібно додати в allowlist.";
  } else if (!result.hasAdminClaim) {
    result.status = "no_admin_claim";
    result.message = "Email в allowlist, але admin claim не встановлено. Потрібно викликати syncAdminClaim після входу.";
  } else {
    result.status = "admin";
    result.message = "Користувач має права адміністратора.";
  }
  
  return result;
});

/**
 * clearMasterDataCache - очистити кеш майстер-даних
 * Потрібен адмін-доступ
 */
exports.clearMasterDataCache = onCall({ region: REGION, cors: true }, async (request) => {
  if (!request.auth?.token?.admin) {
    throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");
  }

  const { clearMasterDataCache } = require("./shared");
  clearMasterDataCache();

  logger.info("Master data cache cleared by admin", { uid: request.auth.uid });

  return {
    success: true,
    message: "Кеш майстер-даних очищено. Наступний запит завантажить оновлені дані."
  };
});

/**
 * updateProductMasterData - швидке редагування безпечних master-полів товару.
 * Шлях до документа productMasterData резолвиться як у getProductMasterData (реальний doc.id);
 * для нової картки — defaultProductMasterDocId(бренд з картки товару, артикул).
 */
exports.updateProductMasterData = onCall({ region: REGION, cors: true }, async (request) => {
  if (!request.auth?.token?.admin) {
    throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");
  }

  const {
    productDocId,
    brand,
    id,
    correctName,
    categories,
    pack,
    tolerances,
    toleranceTags,
    viscosities,
    viscosityTags,
    synonyms,
  } = request.data || {};

  const {
    normalizeArticle,
    normalizeBrandKey,
    str: sharedStr,
    clearMasterDataCache,
    resolveProductMasterFirestoreId,
    defaultProductMasterDocId,
    getProductMasterData,
    normalizePack,
    syncCatalogCategoriesForMaster,
  } = require("./shared");
  const {
    parseToleranceTags,
    normalizeToleranceTags,
    toleranceGroupsFromTags,
  } = require("./shared/tolerances");
  const {
    parseViscosityTags,
    normalizeViscosityTags,
    viscosityGroupsFromTags,
  } = require("./shared/viscosities");
  const cleanProductDocId = sharedStr(productDocId, 200);
  const cleanBrand = sharedStr(brand, 120).replace(/\s{2,}/g, " ").trim();
  const cleanId = normalizeArticle(id);

  if (!cleanProductDocId || !cleanBrand || !cleanId) {
    throw new HttpsError("invalid-argument", "productDocId, brand та id обов'язкові.");
  }

  const cleanList = (value, maxItems = 80, maxLen = 120) => {
    if (!Array.isArray(value)) return [];
    const seen = new Set();
    return value
      .map((item) => sharedStr(item, maxLen))
      .filter(Boolean)
      .filter((item) => {
        const key = item.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, maxItems);
  };

  const safeCorrectName = sharedStr(correctName, 500);
  const safeCategories = cleanList(categories, 50, 120);
  const safePack = normalizePack(pack);
  const safeTolerances = sharedStr(tolerances, 500);
  const safeSynonyms = cleanList(synonyms, 100, 120).map(normalizeArticle).filter(Boolean);
  const explicitToleranceTags = normalizeToleranceTags(toleranceTags);
  const safeToleranceTags = explicitToleranceTags.length
    ? explicitToleranceTags
    : parseToleranceTags(safeTolerances);
  const safeToleranceGroups = toleranceGroupsFromTags(safeToleranceTags);
  const safeViscosities = sharedStr(viscosities, 500);
  const explicitViscosityTags = normalizeViscosityTags(viscosityTags);
  const safeViscosityTags = explicitViscosityTags.length
    ? explicitViscosityTags
    : parseViscosityTags(safeViscosities);
  const safeViscosityGroups = viscosityGroupsFromTags(safeViscosityTags);

  const productRef = db.doc(`/artifacts/${APP_ID}/public/data/products/${cleanProductDocId}`);
  const productSnap = await productRef.get();
  if (!productSnap.exists) {
    throw new HttpsError("not-found", "Товар не знайдено.");
  }

  const product = productSnap.data() || {};
  const productBrand = sharedStr(product.brand, 120).replace(/\s{2,}/g, " ").trim();
  const productArticle = normalizeArticle(product.id);
  if (
    normalizeBrandKey(productBrand) !== normalizeBrandKey(cleanBrand) ||
    productArticle !== cleanId
  ) {
    throw new HttpsError("failed-precondition", "brand/id товару не збігаються з master-карткою.");
  }

  const resolved = await resolveProductMasterFirestoreId(productBrand, product.id);
  const existingMaster = resolved?.row ?? (await getProductMasterData(productBrand, product.id));
  const masterDocId =
    resolved?.firestoreId ?? defaultProductMasterDocId(productBrand, cleanId);
  const masterRef = db.doc(`/artifacts/${APP_ID}/public/data/productMasterData/${masterDocId}`);

  const docBrandField = existingMaster?.brand
    ? sharedStr(existingMaster.brand, 120).replace(/\s{2,}/g, " ").trim()
    : productBrand;
  const docIdField = existingMaster?.id ? normalizeArticle(existingMaster.id) : cleanId;

  const masterPayload = {
    brand: docBrandField,
    id: docIdField,
    correctName: safeCorrectName,
    categories: safeCategories,
    pack: safePack,
    tolerances: safeTolerances,
    toleranceTags: safeToleranceTags,
    toleranceGroups: safeToleranceGroups,
    viscosities: safeViscosities,
    viscosityTags: safeViscosityTags,
    viscosityGroups: safeViscosityGroups,
    synonyms: safeSynonyms,
    updatedAt: FieldValue.serverTimestamp(),
    updatedBy: request.auth.uid,
  };

  const productPayload = {
    categories: safeCategories,
    pack: safePack,
    tolerances: safeTolerances,
    toleranceTags: safeToleranceTags,
    toleranceGroups: safeToleranceGroups,
    viscosities: safeViscosities,
    viscosityTags: safeViscosityTags,
    viscosityGroups: safeViscosityGroups,
    synonyms: safeSynonyms,
    masterDataUpdatedAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  };
  if (safeCorrectName) {
    productPayload.name = safeCorrectName;
  }

  await db.runTransaction(async (tx) => {
    tx.set(masterRef, masterPayload, { merge: true });
    tx.set(productRef, productPayload, { merge: true });
  });

  clearMasterDataCache();

  const catalogSync = await syncCatalogCategoriesForMaster({
    brand: productBrand,
    article: product.id || cleanId,
    synonyms: safeSynonyms,
    categories: safeCategories,
  });

  logger.info("Product master data updated", {
    uid: request.auth.uid,
    productDocId: cleanProductDocId,
    masterDocId,
    categoriesCount: safeCategories.length,
    synonymsCount: safeSynonyms.length,
    catalogScanned: catalogSync.scanned,
    catalogUpdated: catalogSync.updated,
  });

  return {
    success: true,
    productDocId: cleanProductDocId,
    masterDocId,
    productPatch: {
      ...productPayload,
      updatedAt: null,
      masterDataUpdatedAt: null,
      ...(safeCorrectName ? { name: safeCorrectName } : {}),
    },
    masterData: {
      ...masterPayload,
      updatedAt: null,
    },
  };
});

/**
 * deleteProductMasterData - видаляє тільки master-картку товару.
 * Сам документ products/{productDocId} не змінюється.
 */
exports.deleteProductMasterData = onCall({ region: REGION, cors: true }, async (request) => {
  if (!request.auth?.token?.admin) {
    throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");
  }

  const { productDocId, brand, id } = request.data || {};
  const {
    normalizeArticle,
    normalizeBrandKey,
    str: sharedStr,
    clearMasterDataCache,
    resolveProductMasterFirestoreId,
    defaultProductMasterDocId,
  } = require("./shared");

  const cleanProductDocId = sharedStr(productDocId, 200);
  const cleanBrand = sharedStr(brand, 120).replace(/\s{2,}/g, " ").trim();
  const cleanId = normalizeArticle(id);

  if (!cleanProductDocId || !cleanBrand || !cleanId) {
    throw new HttpsError("invalid-argument", "productDocId, brand та id обов'язкові.");
  }

  const productRef = db.doc(`/artifacts/${APP_ID}/public/data/products/${cleanProductDocId}`);
  const productSnap = await productRef.get();
  if (!productSnap.exists) {
    throw new HttpsError("not-found", "Товар не знайдено.");
  }

  const product = productSnap.data() || {};
  const productBrand = sharedStr(product.brand, 120).replace(/\s{2,}/g, " ").trim();
  const productArticle = normalizeArticle(product.id);
  if (
    normalizeBrandKey(productBrand) !== normalizeBrandKey(cleanBrand) ||
    productArticle !== cleanId
  ) {
    throw new HttpsError("failed-precondition", "brand/id товару не збігаються з master-карткою.");
  }

  const resolved = await resolveProductMasterFirestoreId(productBrand, product.id);
  const masterDocId =
    resolved?.firestoreId ?? defaultProductMasterDocId(productBrand, cleanId);
  const masterRef = db.doc(`/artifacts/${APP_ID}/public/data/productMasterData/${masterDocId}`);
  const masterSnap = await masterRef.get();
  await masterRef.delete();
  clearMasterDataCache();

  logger.info("Product master data deleted", {
    uid: request.auth.uid,
    productDocId: cleanProductDocId,
    masterDocId,
    existed: masterSnap.exists,
  });

  return {
    success: true,
    productDocId: cleanProductDocId,
    masterDocId,
    deleted: masterSnap.exists,
  };
});

/**
 * peekProductMasterData — прочитати майстер-картку через той самий резолвер, що імпорт/синки (normalizeBrandKey + кеш).
 * Потрібен адмін. Без повного збігу регістру бренду у Firestore docId.
 */
exports.peekProductMasterData = onCall({ region: REGION, cors: true }, async (request) => {
  if (!request.auth?.token?.admin) {
    throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");
  }

  const { brand, id } = request.data || {};
  const { getProductMasterData, normalizeArticle } = require("./shared");

  const cleanBrand = str(brand, 120).replace(/\s{2,}/g, " ").trim();
  const cleanId = normalizeArticle(id);
  if (!cleanBrand || !cleanId) {
    throw new HttpsError("invalid-argument", "brand та id обов'язкові.");
  }

  let raw = null;
  try {
    raw = await getProductMasterData(cleanBrand, cleanId);
  } catch (e) {
    logger.warn("peekProductMasterData lookup failed", { error: e.message, cleanBrand, cleanId });
  }

  if (!raw) {
    return { success: true, exists: false, data: null };
  }

  const { _isSynonym, ...keep } = raw;
  return {
    success: true,
    exists: true,
    data: {
      brand: keep.brand,
      id: keep.id,
      correctName: keep.correctName,
      categories: keep.categories,
      pack: keep.pack,
      tolerances: keep.tolerances,
      toleranceTags: keep.toleranceTags,
      toleranceGroups: keep.toleranceGroups,
      viscosities: keep.viscosities,
      viscosityTags: keep.viscosityTags,
      viscosityGroups: keep.viscosityGroups,
      synonyms: keep.synonyms,
    },
  };
});

/**
 * monitorProductMasterData - знаходить товари постачальника з незаповненими
 * вибраними master-полями. Працює тільки для адмінів.
 */
exports.monitorProductMasterData = onCall({ region: REGION, cors: true }, async (request) => {
  if (!request.auth?.token?.admin) {
    throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");
  }

  const { supplier, fields, pageSize, cursor } = request.data || {};
  const { normalizeArticle, normalizeSupplier, getProductMasterData } = require("./shared");

  const cleanSupplier = normalizeSupplier(supplier || "Мій склад");
  const allowedFields = new Set([
    "masterExists",
    "correctName",
    "categories",
    "pack",
    "tolerances",
    "viscosities",
    "synonyms",
    "detailBody",
  ]);
  const selectedFields = Array.isArray(fields)
    ? fields.filter((field) => allowedFields.has(field))
    : [];
  const cleanPageSize = Math.min(Math.max(Number(pageSize) || 100, 1), 100);
  const cleanCursor = Math.max(Number(cursor) || 0, 0);
  const maxScanPerCall = 500;

  if (!cleanSupplier) {
    throw new HttpsError("invalid-argument", "supplier обов'язковий.");
  }
  if (!selectedFields.length) {
    throw new HttpsError("invalid-argument", "Оберіть хоча б одне поле для перевірки.");
  }

  const toMillis = (value) => {
    if (!value) return null;
    if (typeof value.toMillis === "function") return value.toMillis();
    if (typeof value.toDate === "function") return value.toDate().getTime();
    if (typeof value._seconds === "number") return value._seconds * 1000;
    return null;
  };

  const isMissing = (field, masterData, detailBody = "") => {
    if (field === "detailBody") return !str(detailBody, 500).trim();
    if (!masterData) return true;
    if (field === "masterExists") return false;
    if (field === "correctName") return !str(masterData.correctName, 500).trim();
    if (field === "categories") return !Array.isArray(masterData.categories) || masterData.categories.length === 0;
    if (field === "pack") return !str(masterData.pack, 200).trim();
    if (field === "tolerances") return !str(masterData.tolerances, 500).trim();
    if (field === "viscosities") return !str(masterData.viscosities, 500).trim();
    if (field === "synonyms") return !Array.isArray(masterData.synonyms) || masterData.synonyms.length === 0;
    return false;
  };

  const supplierProductsCol = db.collection(`/artifacts/${APP_ID}/public/data/supplierProducts`);
  const productsCol = db.collection(`/artifacts/${APP_ID}/public/data/products`);

  const rows = [];
  let scannedCount = 0;
  let nextCursor = cleanCursor || null;
  let hasMore = false;
  let currentOffset = cleanCursor;

  while (rows.length < cleanPageSize && scannedCount < maxScanPerCall) {
    const remainingScan = Math.min(100, maxScanPerCall - scannedCount, cleanPageSize - rows.length);
    let supplierQuery = supplierProductsCol
      .where("supplier", "==", cleanSupplier)
      .offset(currentOffset)
      .limit(remainingScan);

    const supplierSnap = await supplierQuery.get();
    if (supplierSnap.empty) {
      hasMore = false;
      break;
    }

    const supplierDocs = supplierSnap.docs;
    scannedCount += supplierDocs.length;
    currentOffset += supplierDocs.length;
    nextCursor = currentOffset;
    hasMore = supplierDocs.length === remainingScan;

    const productRefs = supplierDocs
      .map((docSnap) => docSnap.data()?.productDocId)
      .filter(Boolean)
      .map((productDocId) => productsCol.doc(productDocId));
    const productSnaps = await Promise.all(productRefs.map((ref) => ref.get()));
    const productByDocId = new Map();
    productSnaps.forEach((productSnap) => {
      if (productSnap.exists) productByDocId.set(productSnap.id, productSnap.data() || {});
    });

    const productPairs = [];
    supplierDocs.forEach((docSnap) => {
      const spData = docSnap.data() || {};
      const productDocId = spData.productDocId;
      const productData = productByDocId.get(productDocId);
      if (!productDocId || !productData) return;

      const brand = str(productData.brand, 120).replace(/\s{2,}/g, " ").trim();
      const pid = normalizeArticle(productData.id);
      if (!brand || !pid) return;

      productPairs.push({ spData, productDocId, productData });
    });

    const wantDetail = selectedFields.includes("detailBody");
    const [masterResults, detailBodies] = await Promise.all([
      Promise.all(
        productPairs.map(({ productData }) =>
          getProductMasterData(productData.brand, productData.id).catch((e) => {
            logger.warn("monitor getProductMasterData failed", {
              brand: productData.brand,
              id: productData.id,
              error: String(e.message || e),
            });
            return null;
          })
        )
      ),
      wantDetail
        ? Promise.all(productPairs.map(async ({ productDocId }) => {
          const snap = await productsCol.doc(productDocId).collection("details").doc("main").get();
          return snap.exists ? str(snap.data()?.body, 500) : "";
        }))
        : Promise.resolve(productPairs.map(() => "")),
    ]);

    for (let idx = 0; idx < productPairs.length; idx++) {
      if (rows.length >= cleanPageSize) break;

      const { spData, productDocId, productData } = productPairs[idx];
      const masterData = masterResults[idx] || null;
      const missingFields = selectedFields.filter((field) => isMissing(field, masterData, detailBodies[idx]));
      if (!missingFields.length) continue;

      const offer = Array.isArray(productData.offers)
        ? productData.offers.find((item) => item?.supplier === cleanSupplier)
        : null;

      rows.push({
        productDocId,
        brand: productData.brand || "",
        id: productData.id || "",
        name: productData.name || "",
        supplier: cleanSupplier,
        stock: offer?.stock ?? 0,
        missingFields,
        masterExists: Boolean(masterData),
        masterUpdatedAt: toMillis(masterData?.updatedAt),
        productUpdatedAt: toMillis(productData.updatedAt),
        masterDataUpdatedAt: toMillis(productData.masterDataUpdatedAt),
        offerUpdatedAt: toMillis(offer?.updatedAt || spData.updatedAt),
        categories: Array.isArray(masterData?.categories)
          ? masterData.categories
          : (Array.isArray(productData.categories) ? productData.categories : []),
        pack: masterData?.pack || productData.pack || "",
        tolerances: masterData?.tolerances || productData.tolerances || "",
        toleranceTags: Array.isArray(masterData?.toleranceTags)
          ? masterData.toleranceTags
          : (Array.isArray(productData.toleranceTags) ? productData.toleranceTags : []),
        toleranceGroups: Array.isArray(masterData?.toleranceGroups)
          ? masterData.toleranceGroups
          : (Array.isArray(productData.toleranceGroups) ? productData.toleranceGroups : []),
        viscosities: masterData?.viscosities || productData.viscosities || "",
        viscosityTags: Array.isArray(masterData?.viscosityTags)
          ? masterData.viscosityTags
          : (Array.isArray(productData.viscosityTags) ? productData.viscosityTags : []),
        viscosityGroups: Array.isArray(masterData?.viscosityGroups)
          ? masterData.viscosityGroups
          : (Array.isArray(productData.viscosityGroups) ? productData.viscosityGroups : []),
        synonyms: Array.isArray(masterData?.synonyms)
          ? masterData.synonyms
          : (Array.isArray(productData.synonyms) ? productData.synonyms : []),
      });
    }

    if (!hasMore) break;
  }

  logger.info("Product master data monitored", {
    uid: request.auth.uid,
    supplier: cleanSupplier,
    fields: selectedFields,
    rows: rows.length,
    scannedCount,
    hasMore,
  });

  return {
    success: true,
    supplier: cleanSupplier,
    fields: selectedFields,
    pageSize: cleanPageSize,
    rows,
    nextCursor,
    hasMore,
    scannedCount,
  };
});

/**
 * resetAdminPassword - скинути пароль адміністратора
 * Працює без автентифікації для першого адміна або з адмін-доступом
 */
exports.resetAdminPassword = onCall({ region: REGION, cors: true }, async (request) => {
  const { email, newPassword } = request.data || {};
  if (!email || !newPassword) {
    throw new HttpsError("invalid-argument", "Email та новий пароль обов'язкові.");
  }
  
  if (newPassword.length < 6) {
    throw new HttpsError("invalid-argument", "Пароль має бути не менше 6 символів.");
  }
  
  const emailLower = String(email).trim().toLowerCase();
  
  // Перевірка: якщо вже є адміни, потрібен адмін-доступ
  const adminAllowlistRef = db.collection(`/artifacts/${APP_ID}/public/meta/adminAllowlist`);
  const existingAdmins = await adminAllowlistRef.limit(1).get();
  
  if (!existingAdmins.empty) {
    // Якщо вже є адміни - потрібен адмін-доступ
    if (!request.auth?.token?.admin) {
      throw new HttpsError("permission-denied", "Потрібен адмін-доступ для скидання паролю.");
    }
  }
  
  // Перевірка чи email в allowlist
  const allowlistRef = db.doc(`/artifacts/${APP_ID}/public/meta/adminAllowlist/${emailLower}`);
  const allowlistSnap = await allowlistRef.get();
  if (!allowlistSnap.exists) {
    throw new HttpsError("not-found", "Email не знайдено в списку адміністраторів.");
  }
  
  // Знаходимо користувача
  let userRecord;
  try {
    userRecord = await auth.getUserByEmail(emailLower);
  } catch (e) {
    if (e.code === "auth/user-not-found") {
      throw new HttpsError("not-found", "Користувач не знайдено в Firebase Authentication.");
    }
    throw new HttpsError("internal", `Помилка пошуку користувача: ${e.message}`);
  }
  
  // Оновлюємо пароль
  await auth.updateUser(userRecord.uid, {
    password: String(newPassword),
  });
  
  logger.info(`Password reset for admin: ${emailLower} (${userRecord.uid})`);
  
  return { 
    success: true, 
    message: `Пароль для ${emailLower} успішно скинуто`,
    uid: userRecord.uid 
  };
});

/* ------------------------- placeOrderV2 (optimized) ------------------------ */
/**
 * Input:
 *  - items: [{ docId? , supplier, brand, id, qty }]
 *  - client: (optional client meta)
 *  - priceCategory: "роздріб" | "ціна 1" | "ціна 2" | "ціна 3" | "ціна опт"
 *  - note: string
 *
 * Behavior:
 *  - Fetch all product docs with getAll (minimize reads)
 *  - Prefer product.publicPrices[category]
 *  - If missing — compute from pricingRules (cached per request, 1 read per supplier)
 */
const VALID_CATEGORIES = ["роздріб","ціна 1","ціна 2","ціна 3","ціна опт"];

function normalizeSupplierId(x) {
  return String(x || "").trim().toLowerCase();
}
function pctToFactor(p) {
  const n = Number(p);
  if (!Number.isFinite(n)) return 1;
  return 1 + n / 100;
}
function pick(obj, arr) {
  for (const k of arr) {
    if (obj && obj[k] != null && String(obj[k]).trim() !== "") return obj[k];
  }
  return undefined;
}
function parseRulesObject(src) {
  if (!src) return null;
  const flatUA = {
    retail: Number(pick(src, ["роздріб", "retailPercent"])),
    p1:     Number(pick(src, ["ціна 1","price1Percent","p1"])),
    p2:     Number(pick(src, ["ціна 2","price2Percent","p2"])),
    p3:     Number(pick(src, ["ціна 3","price3Percent","p3"])),
    opt:    Number(pick(src, ["ціна опт","wholesalePercent","optPercent"])),
  };
  if ([flatUA.retail,flatUA.p1,flatUA.p2,flatUA.p3,flatUA.opt].some(x => Number.isFinite(x))) return flatUA;

  const nested = src.rules || src.markups || src.pricing;
  if (nested) {
    return {
      retail: Number(pick(nested, ["роздріб","retail"])),
      p1:     Number(pick(nested, ["ціна 1","price1","p1"])),
      p2:     Number(pick(nested, ["ціна 2","price2","p2"])),
      p3:     Number(pick(nested, ["ціна 3","price3","p3"])),
      opt:    Number(pick(nested, ["ціна опт","wholesale","opt"])),
    };
  }
  return null;
}
async function makeRulesLoader() {
  const cache = new Map(); // key = supplierId (normalized)
  const coll = db.collection(`/artifacts/${APP_ID}/public/data/pricingRules`);
  return async function getRulesFor(supplierIdRaw) {
    const key = normalizeSupplierId(supplierIdRaw);
    if (!key) return { retail:0, p1:0, p2:0, p3:0, opt:0 };
    if (cache.has(key)) return cache.get(key);
    // 1) try doc with id == supplierId
    let snap = await coll.doc(key).get();
    let obj = snap.exists ? snap.data() : null;
    // 2) otherwise query by supplierId field (random doc id case)
    if (!obj) {
      const q = await coll.where("supplierId", "==", key).limit(1).get();
      if (!q.empty) obj = q.docs[0].data();
    }
    // 3) fallback: try suppliers/{id}
    if (!obj) {
      const sSnap = await db.doc(`/artifacts/${APP_ID}/public/data/suppliers/${key}`).get();
      if (sSnap.exists) obj = sSnap.data();
    }
    const rules = parseRulesObject(obj) || { retail:0, p1:0, p2:0, p3:0, opt:0 };
    cache.set(key, rules);
    return rules;
  };
}
function computePriceFromRules(purchase, rules, category) {
  const factors = {
    "роздріб": pctToFactor(rules.retail),
    "ціна 1": pctToFactor(rules.p1),
    "ціна 2": pctToFactor(rules.p2),
    "ціна 3": pctToFactor(rules.p3),
    "ціна опт": pctToFactor(rules.opt),
  };
  const f = factors[category] || 1;
  const v = Math.round((Number(purchase||0) * f) * 100) / 100;
  return v;
}

exports.placeOrderV2 = onCall({ 
  region: REGION, 
  cors: true,
  maxInstances: RATE_LIMIT_CONFIG.maxInstances,
  concurrency: RATE_LIMIT_CONFIG.concurrency
}, async (req) => {
  const authUid = req.auth?.uid || null;
  if (!authUid) throw new HttpsError("unauthenticated", "Потрібна авторизація.");
  const { items = [], clientRequestId, clientName: rawClientName, clientPhone: rawClientPhone, clientEmail, priceCategory, note, forClientId } = req.data || {};
  const requestedClientId = str(forClientId || "", 128);
  let uid = authUid;
  let orderSource = "portal-v2";
  let createdBy = null;
  if (requestedClientId) {
    if (req.auth?.token?.admin !== true) {
      throw new HttpsError("permission-denied", "Лише адміністратор може оформити замовлення за клієнта.");
    }
    uid = requestedClientId;
    orderSource = "менеджер";
    createdBy = authUid;
  }
  if (!Array.isArray(items) || !items.length) {
    throw new HttpsError("invalid-argument", "Кошик порожній або некоректний.");
  }
  // Категорія ціни завжди береться з серверного профілю клієнта.
  // Фронтовий priceCategory ігнорується — клієнт не може сам обрати собі ціну.
  let category = "ціна 1";
  let managerClient = null;
  try {
    const clientRef = db.doc(`/artifacts/${APP_ID}/public/data/clients/${uid}`);
    const clientSnap = await clientRef.get();
    if (clientSnap.exists) {
      managerClient = clientSnap.data() || {};
      const fromProfile = managerClient.priceType;
      category = VALID_CATEGORIES.includes(fromProfile) ? fromProfile : "ціна 1";
    } else if (orderSource === "менеджер") {
      throw new HttpsError("not-found", "Клієнта не знайдено.");
    }
  } catch (e) {
    if (e instanceof HttpsError) throw e;
    logger.warn("placeOrderV2: failed to load client priceType, using fallback", { uid, error: String(e && e.message || e) });
  }

  // Idempotency by clientRequestId
  const lockId = str(clientRequestId || "", 128);
  if (lockId) {
    const dup = await db.collection(`/artifacts/${APP_ID}/public/data/orders`)
      .where("clientRequestId", "==", lockId).limit(1).get();
    if (!dup.empty) {
      const d = dup.docs[0];
      return { orderId: d.id, orderNumber: d.get("orderNumber") || null, reused: true };
    }
  }

  // Prepare product queries (по brand+id, без supplier)
  const productQueries = [];
  const byIndex = [];
  const { normalizeBrand, normalizeArticle } = require("./shared");
  
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    let docId = it.docId;
    let supplier = String(it.supplier || "").trim();
    
    if (!docId) {
      const brand = String(it.brand || "").trim();
      const id = String(it.id || "").trim().toUpperCase();
      if (!brand || !id) {
        throw new HttpsError("invalid-argument", "item без docId має містити brand, id.");
      }
      // НОВИЙ docId (без supplier)
      docId = `${brand}-${id}`.replace(/\s+/g,"-").replace(/[^\w.-]/g,"_");
    }
    
    if (!supplier) {
      throw new HttpsError("invalid-argument", "item має містити supplier для вибору пропозиції.");
    }
    
    productQueries.push({
      docId,
      supplier,
      brand: it.brand,
      id: it.id
    });
    byIndex.push({ i, docId, supplier, qty: Math.max(1, Number(it.qty ?? it.quantity ?? 1)) });
  }

  // Batch get products
  const prodRefs = productQueries.map(q => db.doc(`/artifacts/${APP_ID}/public/data/products/${q.docId}`));
  const snaps = await db.getAll(...prodRefs);
  const getRulesFor = await makeRulesLoader();

  // Завантажуємо правила ціноутворення клієнта
  let clientPricingRules = null;
  try {
    const rulesRef = db.doc(`/artifacts/${APP_ID}/public/data/clientPricingRules/${uid}`);
    const rulesSnap = await rulesRef.get();
    if (rulesSnap.exists) {
      const data = rulesSnap.data();
      // Міграція: якщо є старі поля, конвертуємо
      let globalAdjustment = 0;
      if (data.globalAdjustment !== undefined) {
        globalAdjustment = Number(data.globalAdjustment || 0);
      } else {
        const discount = Number(data.globalDiscount || 0);
        const markup = Number(data.globalMarkup || 0);
        globalAdjustment = markup - discount;
      }
      
      const rules = Array.isArray(data.rules) ? data.rules.map(rule => {
        if (rule.adjustment !== undefined) return rule;
        const discount = Number(rule.discount || 0);
        const markup = Number(rule.markup || 0);
        return { ...rule, adjustment: markup - discount };
      }) : [];
      
      clientPricingRules = {
        globalAdjustment,
        rules
      };
    }
  } catch (e) {
    logger.warn("Failed to load client pricing rules", e);
  }

  // Helper функція для знаходження правила
  const findRule = (rules, type, brand, id, supplier) => {
    if (!rules || !rules.rules || !Array.isArray(rules.rules)) return null;
    for (const rule of rules.rules) {
      if (rule.type === "product" && type === "product" && rule.brand === brand && rule.id === id) return rule;
      if (rule.type === "brand" && type === "brand" && rule.brand === brand) return rule;
      if (rule.type === "supplier" && type === "supplier" && rule.supplier === supplier) return rule;
    }
    return null;
  };

  // Helper функція для обчислення ціни з правилами
  const calculatePriceWithRules = (product, offer, defaultPriceGroup) => {
    if (!offer || !offer.publicPrices) {
      return { price: 0, priceGroup: defaultPriceGroup || "роздріб", defaultPriceGroup: defaultPriceGroup || "роздріб", hasAdjustment: false };
    }

    // Стартуємо з defaultPriceGroup (наприклад, client.priceType або переданий priceCategory)
    let priceGroup = defaultPriceGroup || "роздріб";
    let adjustment = 0;
    const originalDefaultPriceGroup = defaultPriceGroup || "роздріб";
    
    if (clientPricingRules && clientPricingRules.rules) {
      const productRule = findRule(clientPricingRules, "product", product.brand, product.id, null);
      if (productRule) {
        priceGroup = productRule.priceGroup;
        adjustment = Number(productRule.adjustment || 0);
      } else {
        const brandRule = findRule(clientPricingRules, "brand", product.brand, null, null);
        if (brandRule) {
          priceGroup = brandRule.priceGroup;
          adjustment = Number(brandRule.adjustment || 0);
        } else {
          const supplierRule = findRule(clientPricingRules, "supplier", null, null, offer.supplier);
          if (supplierRule) {
            priceGroup = supplierRule.priceGroup;
            adjustment = Number(supplierRule.adjustment || 0);
          }
        }
      }
    }
    
    let basePrice = offer.publicPrices[priceGroup];
    if (!basePrice || basePrice <= 0) {
      basePrice = offer.publicPrices.роздріб;
      if (!basePrice || basePrice <= 0) {
        return { price: 0, priceGroup: originalDefaultPriceGroup, defaultPriceGroup: originalDefaultPriceGroup, hasAdjustment: false };
      }
    }
    
    let price = basePrice;
    // Застосовуємо персональний adjustment (може бути негативним для знижки або позитивним для націнки)
    price = price * (1 + adjustment/100);
    
    // Застосовуємо загальний adjustment
    let hasGlobalAdjustment = false;
    if (clientPricingRules) {
      const globalAdjustment = Number(clientPricingRules.globalAdjustment || 0);
      if (globalAdjustment !== 0) {
        price = price * (1 + globalAdjustment/100);
        hasGlobalAdjustment = true;
      }
    }
    
    const hasAdjustment = adjustment !== 0 || hasGlobalAdjustment;
    
    return {
      price: Math.ceil(price * 100) / 100,
      priceGroup: priceGroup,
      defaultPriceGroup: originalDefaultPriceGroup,
      hasAdjustment: hasAdjustment
    };
  };

  const orderItems = [];
  let total = 0;

  for (let k = 0; k < snaps.length; k++) {
    const snap = snaps[k];
    const meta = byIndex[k];
    if (!snap.exists) {
      throw new HttpsError("not-found", `Товар не знайдено: ${meta.docId}`);
    }
    const p = snap.data();
    const qty = meta.qty;
    const supplierNorm = String(meta.supplier || "").trim();

    // Знаходимо пропозицію від постачальника
    const offer = p.offers && Array.isArray(p.offers) 
      ? p.offers.find(o => o.supplier === supplierNorm)
      : null;
    
    if (!offer) {
      throw new HttpsError("not-found", `Пропозиція від постачальника "${supplierNorm}" не знайдена для товару ${meta.docId}`);
    }

    // Обчислюємо ціну з урахуванням правил клієнта
    let unitPrice = 0;
    let priceGroup = category;
    let defaultPriceGroup = category;
    let hasAdjustment = false;
    
    if (clientPricingRules) {
      const priceBefore = offer?.publicPrices?.[category] || offer?.publicPrices?.["роздріб"] || 0;
      const priceResult = calculatePriceWithRules(
        { brand: p.brand, id: p.id },
        offer,
        category
      );
      unitPrice = priceResult.price;
      priceGroup = priceResult.priceGroup;
      defaultPriceGroup = priceResult.defaultPriceGroup;
      hasAdjustment = priceResult.hasAdjustment;
      
    } else {
      // Стара логіка (fallback)
      unitPrice = Number(offer?.publicPrices?.[category]);
      if (!Number.isFinite(unitPrice)) {
        const rules = await getRulesFor(supplierNorm);
        const retail = Number(offer?.publicPrices?.["роздріб"]);
        if (Number.isFinite(retail) && category !== "роздріб") {
          const fRetail = 1 + (rules.retail||0)/100;
          const fCat = 1 + ({
            "ціна 1": rules.p1,
            "ціна 2": rules.p2,
            "ціна 3": rules.p3,
            "ціна опт": rules.opt,
          }[category] || 0)/100;
          unitPrice = Math.round(retail * (fCat / (fRetail || 1)) * 100) / 100;
        } else {
          unitPrice = retail ?? 0;
        }
      }
      priceGroup = category;
      defaultPriceGroup = category;
      hasAdjustment = false;
    }

    if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
      throw new HttpsError("failed-precondition", `Нема валідної ціни для ${meta.docId} (${category}).`);
    }

    const lineTotal = Math.round(unitPrice * qty * 100) / 100;
    total = Math.round((total + lineTotal) * 100) / 100;

    orderItems.push({
      id: p.id,
      docId: snap.id,
      name: str(p.name, 600),
      brand: p.brand,
      supplier: supplierNorm,
      price: unitPrice,
      quantity: qty,
      lineStatus: "Очікує підтвердження",
      quantityConfirmed: qty,
      quantityCancelled: 0,
      // Метадані про цінову політику
      priceGroup: priceGroup,
      defaultPriceGroup: defaultPriceGroup,
      hasAdjustment: hasAdjustment,
    });
  }

  // Order number (transactional counter)
  const counterRef = db.doc(`/artifacts/${APP_ID}/public/meta/counters/counters`);
  let orderNumber = null;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(counterRef);
    const next = (snap.exists ? snap.data().orderSeq || 0 : 0) + 1;
    tx.set(counterRef, { orderSeq: next }, { merge: true });
    orderNumber = next;
  });

  // Створення замовлення + м'яке резервування «Мій склад» в одній транзакції
  // (журнал + warehouseReserved; тригер onOrderReservationSync після коміту дасть delta=0).
  const {
    claimReservationsInTx,
    reservationsRef,
    productRef: warehouseProductRef,
    WAREHOUSE_SUPPLIER,
  } = require("./reservations");

  const ref = db.collection(`/artifacts/${APP_ID}/public/data/orders`).doc();
  const warehouseDocIds = [
    ...new Set(
      orderItems
        .filter((it) => it.supplier === WAREHOUSE_SUPPLIER && it.docId)
        .map((it) => String(it.docId))
    ),
  ];

  await db.runTransaction(async (tx) => {
    const snapsByDocId = new Map();
    for (const docId of warehouseDocIds) {
      snapsByDocId.set(docId, await tx.get(warehouseProductRef(docId)));
    }
    const journal = claimReservationsInTx(tx, orderItems, snapsByDocId);
    if (Object.keys(journal).length) {
      tx.set(reservationsRef(ref.id), {
        items: journal,
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    tx.set(ref, {
      clientId: uid,
      items: orderItems,
      total: total,
      status: "Нове",
      orderNumber,
      archived: false,
      clientRequestId: lockId || null,
      clientName: str(managerClient?.name || rawClientName, 200),
      clientPhone: str(managerClient?.phone || rawClientPhone, 50),
      clientEmail: str(clientEmail, 200),
      note: str(note, 2000),
      createdAt: FieldValue.serverTimestamp(),
      source: orderSource,
      ...(createdBy ? { createdBy } : {}),
    });
  });

  // Бейджі перераховує onOrderCountsSync після запису документа.
  logger.info("placeOrderV2 created", { orderId: ref.id, items: items.length, total, source: orderSource, createdBy });
  return { orderId: ref.id, orderNumber, total };
});

const { onSchedule } = require("firebase-functions/v2/scheduler");

// Archive completed orders older than 15 days
exports.archiveOldCompletedOrders = onSchedule(
  {
    schedule: "0 3 * * *", // Every day at 03:00
    timeZone: "Europe/Kyiv",
    region: REGION,
  },
  async () => {
    try {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - 15);
      
      const ordersRef = db.collection(`/artifacts/${APP_ID}/public/data/orders`);
      const oldCompleted = await ordersRef
        .where("status", "==", "Завершено")
        .get();
      
      const batches = [];
      let currentBatch = db.batch();
      let batchCount = 0;
      let totalCount = 0;
      
      for (const docSnap of oldCompleted.docs) {
        const data = docSnap.data();
        // Skip if already archived
        if (data.archived === true) continue;
        
        const createdAt = data.createdAt?.toDate?.() || data.createdAt;
        if (createdAt && createdAt < cutoffDate) {
          currentBatch.update(docSnap.ref, { archived: true });
          batchCount++;
          totalCount++;
          
          if (batchCount >= 500) {
            batches.push(currentBatch);
            currentBatch = db.batch();
            batchCount = 0;
          }
        }
      }
      
      if (batchCount > 0) {
        batches.push(currentBatch);
      }
      
      for (const b of batches) {
        await b.commit();
      }
      
      logger.info(`Archived ${totalCount} completed orders older than 15 days`);
    } catch (e) {
      logger.error("archiveOldCompletedOrders error", { error: e.message, stack: e.stack });
    }
  }
);

exports.indexDocsFromDrive = onSchedule(
  { schedule: "0 9-18 * * 1-5", timeZone: "Europe/Kyiv", region: REGION },
  async () => {
    if (!DOCS_FOLDER_ID) return null;
    // docsIndex ніким не читається; після переходу на агента (рядки накладних у invoiceLines) індексацію Drive пропускаємо
    const syncSnap = await db.doc(`/artifacts/${APP_ID}/public/meta/syncState/syncState`).get();
    if (syncSnap.exists && syncSnap.data().settlementsSource === "agent") return null;
    const drive = await mkDrive();
    const res = await drive.files.list({
      q: `'${DOCS_FOLDER_ID}' in parents and mimeType='text/csv' and trashed=false`,
      fields: "files(id,name,size,modifiedTime)",
      pageSize: 1000,
    });
    const files = res.data.files || [];
    for (const f of files) {
      const meta = parseFilename(f.name);
      if (!meta) continue;
      const key = makeDocKey(meta);
      await db.doc(`/artifacts/${APP_ID}/private/data/docsIndex/${key}`).set({
        driveFileId: f.id,
        name: f.name,
        size: Number(f.size||0),
        modifiedTime: f.modifiedTime || null,
        updatedAt: FieldValue.serverTimestamp(),
      }, { merge: true });
    }
    return null;
  }
);

// ===== callable: видати рядки документа за type/docNumber/clientCode/currency =====
// ===== callable: показ рядків видаткової накладної =====
exports.getDocDetails = onCall({ region: REGION, cors: true }, async (request) => {
  // 0) автентифікація
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Потрібна авторизація.");

  // 0.1) rate-limit (N запитів / хвилина на uid)
  const RATE_LIMIT = 30;
  const WINDOW_MS  = 60 * 1000;
  const rateRef = db.doc(`/artifacts/${APP_ID}/private/security/ratelimit/${uid}`);
  await db.runTransaction(async (tx) => {
    const now = Date.now();
    const snap = await tx.get(rateRef);
    const data = snap.exists ? snap.data() : {};
    const windowStart = Number(data?.windowStart || 0);
    let count = Number(data?.count || 0);

    if (!windowStart || now - windowStart >= WINDOW_MS) {
      // нове вікно
      tx.set(rateRef, { windowStart: now, count: 1 }, { merge: true });
    } else {
      if (count >= RATE_LIMIT) throw new HttpsError("resource-exhausted", "Занадто багато запитів.");
      tx.update(rateRef, { count: count + 1 });
    }
  });

  // 1) вхідні параметри + нормалізація
  const { type, docNumber, currency } = request.data || {};
  const t   = Number(type);
  const num = String(docNumber || "").trim();
  const cur = String(currency || "").trim().toUpperCase();
  if (!t || !num || !cur) {
    throw new HttpsError("invalid-argument", "Вкажіть: type, docNumber, currency.");
  }

  // 2) Клієнт бачить лише свій код з clientsAuth. Адмін може відкрити накладну клієнта з дебіторки.
  const isAdmin = request.auth?.token?.admin === true;
  let authCode = "";
  if (!isAdmin) {
    try {
      const mapRef = db.doc(`/artifacts/${APP_ID}/private/data/clientsAuth/${uid}`);
      const mapSnap = await mapRef.get();
      authCode = String(mapSnap.get("code") || "").trim();
    } catch (e) {
      logger.warn(`Could not read clientCode from clientsAuth for ${uid}, using uid directly`);
    }
  }
  const resolved = resolveDocClientCode({
    isAdmin,
    uid,
    authCode,
    requestedClientId: request.data?.clientId,
  });
  if (resolved.error) throw new HttpsError("invalid-argument", "Некоректний клієнт.");
  const code = resolved.code;

  // 2) Перевірка існування клієнта
  const clientSnap = await db.doc(`/artifacts/${APP_ID}/public/data/clients/${code}`).get();
  if (!clientSnap.exists) throw new HttpsError("permission-denied", "Немає доступу до документа.");

  // 3) Накладна має бути в журналі взаєморозрахунків саме цього клієнта (видаткова, збігається номер).
  //    Єдина відповідь "не знайдено" - не розкриваємо, чи документ існує в іншого клієнта.
  const ledgerSnap = await db
    .collection(`/artifacts/${APP_ID}/public/data/settlements/${code}/ledger-${cur}`)
    .where("docNumber", "==", num)
    .limit(5)
    .get();
  const ledgerDocs = ledgerSnap.docs
    .map((d) => d.data())
    .filter((d) => d.docCode === "VNAKL" || String(d.docType || "").toLowerCase().includes("видаткова"));
  if (ledgerDocs.length === 0) {
    throw new HttpsError("not-found", "Документ не знайдено.");
  }

  const fmtItems = (rows) => rows.map((r) => ({
    code:  String(r.code || r.Код || r.Артикул || r.sku || "").trim(),
    name:  String(r.name || r.Найменування || r.Опис || "").trim(),
    qty:   Number(r.cnt || r.qty || r.Кількість || r.amount || r.кількість || 0),
    price: Number(String(r.price || r.Ціна || r['Ціна з ПДВ'] || 0).replace(',', '.')),
    discount: Number(String(r.discount || r['Знижка'] || 0).replace(',', '.')),
    sum:   Number(String(r.total || r.sum || r.Сума || r['Сума з ПДВ'] || 0).replace(',', '.')),
    unit:  String(r.unit || r.од || r.Одиниця || "").trim(),
    note:  String(r.note || r.Примітка || "").trim(),
  }));

  // 4) Основне джерело - рядки, які веде локальний агент (invoiceLines у приватній колекції)
  let items = null;
  let source = "firestore";
  for (const l of ledgerDocs) {
    const docId = String(l.docId || "").trim();
    if (!/^\d{1,20}$/.test(docId)) continue;
    const snap = await db.doc(`/artifacts/${APP_ID}/private/data/invoiceLines/${docId}`).get();
    if (!snap.exists) continue;
    const d = snap.data();
    if (String(d.clientId) !== code || String(d.currency) !== cur) continue; // чужий або інша валюта
    items = (Array.isArray(d.lines) ? d.lines : []).map((r) => ({
      code: String(r.code || ""),
      name: String(r.name || ""),
      qty: Number(r.qty || 0),
      price: Number(r.price || 0),
      discount: Number(r.discount || 0),
      sum: Number(r.sum || 0),
      unit: String(r.unit || ""),
      note: "",
    }));
    break;
  }

  // 5) Запасний канал (поки агент не заповнив рядки): CSV з Google Drive
  if (items === null) {
    source = "drive";
    if (!DOCS_FOLDER_ID) throw new HttpsError("not-found", "Документ не знайдено.");
    const drive = await mkDrive();
    const fileName = `${t}_${num}_${code}_${cur}.csv`;
    const filesResp = await drive.files.list({
      q: `name='${fileName}' and '${DOCS_FOLDER_ID}' in parents and mimeType='text/csv' and trashed=false`,
      fields: "files(id,name)",
      pageSize: 1,
    });
    if (!filesResp.data.files || filesResp.data.files.length === 0) {
      throw new HttpsError("not-found", "Документ не знайдено.");
    }
    const fileResp = await drive.files.get({ fileId: filesResp.data.files[0].id, alt: "media" }, { responseType: "arraybuffer" });
    items = fmtItems(parseCsvBuffer(Buffer.from(fileResp.data)));
  }

  // 6) Аудит успішної видачі
  await db.collection(`/artifacts/${APP_ID}/private/security/auditLogs`).add({
    at: FieldValue.serverTimestamp(),
    uid, clientCode: code, docNumber: num, currency: cur, type: t,
    status: "ok", source, asAdmin: resolved.asAdmin === true
  });

  return { items, cached: false };
});

// ===== callable: завантажити повну історію взаєморозрахунків з Google Drive =====
/* --------------------------- Client Pricing Rules --------------------------- */
/**
 * getClientPricingRules - отримати персональні правила ціноутворення для клієнта
 */
exports.getCurrencyRate = onCall({ region: REGION, cors: true }, async (request) => {
  try {
    const currencyRatesRef = db.doc(`/artifacts/${APP_ID}/public/meta/currencyRates/uahToEur`);
    const snap = await currencyRatesRef.get();
    
    if (!snap.exists) {
      return { rate: null, updatedAt: null, error: "Currency rate not found" };
    }
    
    const data = snap.data();
    return {
      rate: data.rate || null,
      updatedAt: data.updatedAt || null,
    };
  } catch (e) {
    logger.error("getCurrencyRate error:", e);
    throw new HttpsError("internal", "Failed to get currency rate");
  }
});

exports.getClientPricingRules = onCall({ region: REGION, cors: true }, async (request) => {
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Потрібна авторизація.");

  const { clientId } = request.data || {};
  if (!clientId) throw new HttpsError("invalid-argument", "clientId обов'язковий");

  // Лише адмін або сам клієнт може читати свої правила
  const isAdmin = request.auth?.token?.admin === true;
  if (!isAdmin && uid !== String(clientId)) {
    throw new HttpsError("permission-denied", "Немає доступу.");
  }
  
  const rulesRef = db.doc(`/artifacts/${APP_ID}/public/data/clientPricingRules/${clientId}`);
  const snap = await rulesRef.get();
  
  if (!snap.exists) {
    return {
      globalAdjustment: 0,
      rules: []
    };
  }
  
  const data = snap.data();
  // Міграція: якщо є старі поля, конвертуємо в adjustment
  let globalAdjustment = 0;
  if (data.globalAdjustment !== undefined) {
    globalAdjustment = Number(data.globalAdjustment || 0);
  } else {
    // Конвертація зі старих полів (для сумісності)
    const discount = Number(data.globalDiscount || 0);
    const markup = Number(data.globalMarkup || 0);
    globalAdjustment = markup - discount; // Якщо discount=2, markup=0 → adjustment=-2
  }
  
  // Конвертація правил
  const rules = Array.isArray(data.rules) ? data.rules.map(rule => {
    if (rule.adjustment !== undefined) {
      return rule;
    }
    // Конвертація зі старих полів
    const discount = Number(rule.discount || 0);
    const markup = Number(rule.markup || 0);
    return {
      ...rule,
      adjustment: markup - discount
    };
  }) : [];
  
  return {
    globalAdjustment,
    rules
  };
});

/**
 * setClientPricingRules - зберегти персональні правила ціноутворення для клієнта
 */
exports.setClientPricingRules = onCall({ region: REGION, cors: true }, async (request) => {
  // Перевірка адміна
  if (!request.auth?.token?.admin) {
    throw new HttpsError("permission-denied", "Потрібні права адміна");
  }
  
  const { clientId, globalAdjustment, rules } = request.data || {};
  if (!clientId) throw new HttpsError("invalid-argument", "clientId обов'язковий");
  
  // Валідація
  const validAdjustment = Math.max(-100, Math.min(100, Number(globalAdjustment || 0)));
  
  if (!Array.isArray(rules)) {
    throw new HttpsError("invalid-argument", "rules має бути масивом");
  }
  
  // Валідація правил
  const validPriceGroups = ["роздріб", "ціна 1", "ціна 2", "ціна 3", "ціна опт"];
  const validTypes = ["product", "brand", "supplier"];
  
  const validatedRules = [];
  for (const rule of rules) {
    if (!validTypes.includes(rule.type)) {
      throw new HttpsError("invalid-argument", `Невірний тип правила: ${rule.type}`);
    }
    if (!validPriceGroups.includes(rule.priceGroup)) {
      throw new HttpsError("invalid-argument", `Невірна градація: ${rule.priceGroup}`);
    }
    
    // Міграція: якщо є старі поля, конвертуємо
    let adjustment = 0;
    if (rule.adjustment !== undefined) {
      adjustment = Math.max(-100, Math.min(100, Number(rule.adjustment || 0)));
    } else {
      // Конвертація зі старих полів (для сумісності)
      const discount = Number(rule.discount || 0);
      const markup = Number(rule.markup || 0);
      adjustment = markup - discount;
    }
    
    const validatedRule = {
      type: rule.type,
      priceGroup: rule.priceGroup,
      adjustment: adjustment
    };
    
    if (rule.type === "product") {
      if (!rule.brand || !rule.id) {
        throw new HttpsError("invalid-argument", "Правило типу 'product' має містити brand та id");
      }
      validatedRule.brand = String(rule.brand).trim();
      validatedRule.id = String(rule.id).trim().toUpperCase();
    } else if (rule.type === "brand") {
      if (!rule.brand) {
        throw new HttpsError("invalid-argument", "Правило типу 'brand' має містити brand");
      }
      validatedRule.brand = String(rule.brand).trim();
    } else if (rule.type === "supplier") {
      if (!rule.supplier) {
        throw new HttpsError("invalid-argument", "Правило типу 'supplier' має містити supplier");
      }
      validatedRule.supplier = String(rule.supplier).trim();
    }
    
    validatedRules.push(validatedRule);
  }
  
  // Збереження
  const rulesRef = db.doc(`/artifacts/${APP_ID}/public/data/clientPricingRules/${clientId}`);
  await rulesRef.set({
    globalAdjustment: validAdjustment,
    rules: validatedRules,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: false });
  
  return { success: true, message: "Правила збережено" };
});

exports.getSettlementsFromDrive = onCall({ region: REGION, cors: true }, async (request) => {
  // 0) автентифікація
  const uid = request.auth?.uid;
  if (!uid) throw new HttpsError("unauthenticated", "Потрібна авторизація.");

  // 1) вхідні параметри
  const { currency, startDate, endDate } = request.data || {};
  const cur = String(currency || "").trim().toUpperCase();
  if (!cur) throw new HttpsError("invalid-argument", "Вкажіть currency.");

  // 2) Використовуємо uid напряму як clientCode
  // (згідно з auth.js, code встановлюється як String(clientId), тобто code === uid)
  // Але спробуємо спочатку отримати з clientsAuth, якщо не знайдено - використовуємо uid
  let code = String(uid).trim();
  try {
    const mapRef = db.doc(`/artifacts/${APP_ID}/private/data/clientsAuth/${uid}`);
    const mapSnap = await mapRef.get();
    const codeFromAuth = String(mapSnap.get("code") || "").trim();
    if (codeFromAuth) {
      code = codeFromAuth;
    }
  } catch (e) {
    // Якщо не вдалося прочитати з clientsAuth, використовуємо uid
    logger.warn(`Could not read clientCode from clientsAuth for ${uid}, using uid directly`);
  }

  // 3) Знаходимо файл у Google Drive
  // Формат файлу: 00010_UAH.csv (5 цифр з ведучими нулями + валюта)
  // Але code може бути без ведучих нулів, тому шукаємо обидва варіанти
  const drive = await mkDrive();
  
  // Формуємо code з ведучими нулями (5 цифр)
  const paddedCode = String(code).padStart(5, '0');
  const fileName1 = `${paddedCode}_${cur}.csv`;
  const fileName2 = `${code}_${cur}.csv`; // На випадок, якщо файл без ведучих нулів
  
  // Шукаємо файл (спочатку з ведучими нулями, потім без)
  let filesResp = await drive.files.list({
    q: `name='${fileName1}' and '${SETTLEMENTS_FOLDER_ID}' in parents and mimeType='text/csv' and trashed=false`,
    fields: "files(id,name)",
    pageSize: 1,
  });
  
  if (!filesResp.data.files || filesResp.data.files.length === 0) {
    // Якщо не знайдено, шукаємо без ведучих нулів
    filesResp = await drive.files.list({
      q: `name='${fileName2}' and '${SETTLEMENTS_FOLDER_ID}' in parents and mimeType='text/csv' and trashed=false`,
      fields: "files(id,name)",
      pageSize: 1,
    });
  }

  if (!filesResp.data.files || filesResp.data.files.length === 0) {
    throw new HttpsError("not-found", `Файл ${fileName1} або ${fileName2} не знайдено.`);
  }

  const fileId = filesResp.data.files[0].id;

  // 4) Завантажуємо та парсимо CSV
  const fileResp = await drive.files.get({ fileId, alt: "media" }, { responseType: "arraybuffer" });
  const rows = parseCsvBuffer(Buffer.from(fileResp.data));

  // 5) Фільтруємо за датами та розраховуємо startingBalance
  let filteredRows = rows;
  let startingBalance = 0;
  
  if (startDate || endDate) {
    const start = startDate ? new Date(startDate) : null;
    const end = endDate ? new Date(endDate) : null;
    if (end) end.setHours(23, 59, 59, 999);

    // Розраховуємо баланс на початок періоду (сума всіх delta до startDate)
    if (start) {
      for (const row of rows) {
        const docDate = parseSettlementsDate(row.document_date);
        if (docDate && docDate < start) {
          startingBalance += parseSettlementsNumber(row.amount);
        }
      }
    }

    filteredRows = rows.filter((row) => {
      const docDate = parseSettlementsDate(row.document_date);
      if (!docDate) return false;
      if (start && docDate < start) return false;
      if (end && docDate > end) return false;
      return true;
    });
  }

  // 6) Перетворюємо в формат для фронту
  const items = filteredRows.map((row) => {
    const docDate = parseSettlementsDate(row.document_date);
    return {
      date: docDate ? docDate.toISOString() : null,
      docNumber: String(row.document_number || "").trim(),
      docType: String(row.document_type || "").trim(),
      docCode: String(row.document_type_code || "").trim(),
      docId: String(row.document_id || "").trim(),
      expense: parseSettlementsNumber(row.expense),
      income: parseSettlementsNumber(row.income),
      delta: parseSettlementsNumber(row.amount),
      currency: cur,
      seq: Number(row.sequence) || 0,
    };
  });

  // 7) Сортуємо за датою
  items.sort((a, b) => {
    const dateA = a.date ? new Date(a.date).getTime() : 0;
    const dateB = b.date ? new Date(b.date).getTime() : 0;
    return dateB - dateA; // від нових до старих
  });

  return { items, total: items.length, startingBalance };
});

/**
 * listClientReceivables — борги клієнтів з settlements/.../balances.
 * Як на порталі: додатне сальдо в базі означає, що клієнт винен.
 */
exports.listClientReceivables = onCall({ region: REGION, cors: true }, async (request) => {
  if (!isAdminReq(request)) {
    throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");
  }

  const toMillis = (value) => {
    if (!value) return null;
    if (typeof value.toMillis === "function") return value.toMillis();
    if (typeof value._seconds === "number") return value._seconds * 1000;
    return null;
  };

  const clientRefs = await db.collection(`/artifacts/${APP_ID}/public/data/settlements`).listDocuments();
  const byClient = new Map();
  let balanceDocs = 0;
  for (let i = 0; i < clientRefs.length; i += 20) {
    const chunk = clientRefs.slice(i, i + 20);
    const balanceSnaps = await Promise.all(chunk.map((clientRef) => clientRef.collection("balances").get()));
    balanceSnaps.forEach((balanceSnap, index) => {
      const clientId = chunk[index].id;
      balanceDocs += balanceSnap.size;
      balanceSnap.docs.forEach((docSnap) => {
        const data = docSnap.data() || {};
        const currency = String(data.currency || docSnap.id || "").toUpperCase();
        if (!currency) return;
        const row = byClient.get(clientId) || { clientId, balances: {}, updatedAt: null };
        row.balances[currency] = Number(data.balance || 0);
        const updated = toMillis(data.lastImportedAt);
        if (updated && (!row.updatedAt || updated > row.updatedAt)) row.updatedAt = updated;
        byClient.set(clientId, row);
      });
    });
  }

  const ids = [...byClient.keys()];
  const names = new Map();
  for (let i = 0; i < ids.length; i += 200) {
    const chunk = ids.slice(i, i + 200);
    const refs = chunk.map((id) => db.doc(`/artifacts/${APP_ID}/public/data/clients/${id}`));
    const clientSnaps = refs.length ? await db.getAll(...refs) : [];
    clientSnaps.forEach((clientSnap) => {
      if (!clientSnap.exists) return;
      const data = clientSnap.data() || {};
      names.set(clientSnap.id, {
        name: str(data.name, 200),
        phone: str(data.phone, 40),
      });
    });
  }

  const rows = [...byClient.values()].map((row) => {
    const client = names.get(row.clientId) || {};
    const owed = {};
    Object.entries(row.balances).forEach(([currency, balance]) => {
      if (balance > 0) owed[currency] = Math.round(balance * 100) / 100;
    });
    const credit = {};
    Object.entries(row.balances).forEach(([currency, balance]) => {
      if (balance < 0) credit[currency] = Math.round(Math.abs(balance) * 100) / 100;
    });
    return {
      clientId: row.clientId,
      name: client.name || "",
      phone: client.phone || "",
      owed,
      credit,
      updatedAt: row.updatedAt,
    };
  }).filter((row) => names.has(row.clientId) && (Object.keys(row.owed).length || Object.keys(row.credit).length));

  rows.sort((a, b) => (b.owed.UAH || 0) - (a.owed.UAH || 0) || (b.owed.EUR || 0) - (a.owed.EUR || 0) || String(a.name || a.clientId).localeCompare(String(b.name || b.clientId), "uk"));

  const totals = {};
  rows.forEach((row) => {
    Object.entries(row.owed).forEach(([currency, amount]) => {
      totals[currency] = Math.round(((totals[currency] || 0) + amount) * 100) / 100;
    });
  });

  logger.info("listClientReceivables", { uid: request.auth.uid, clients: rows.length, settlementClients: clientRefs.length, balanceDocs });
  return { rows, totals, scanned: clientRefs.length };
});

// Допоміжна функція для парсингу дати (як у settlements.js)
function parseSettlementsDate(dateStr) {
  if (!dateStr) return null;
  const s = String(dateStr).trim().replace(/\./g, "-");
  const parts = s.split("-");
  if (parts.length !== 3) return null;
  const day = parts[0].length === 4 ? parts[2] : parts[0];
  const month = parts[1];
  const year = parts[0].length === 4 ? parts[0] : parts[2];
  const d = new Date(Date.UTC(Number(year), Number(month) - 1, Number(day), 12, 0, 0));
  return d.toString() !== "Invalid Date" ? d : null;
}

function parseSettlementsNumber(str) {
  if (str == null) return 0;
  const s = String(str).replace(/\s/g, "").replace("+", "").replace(",", ".");
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

/* --------------------------- Client Management --------------------------- */
const { schemas, validateData } = require("./shared/validation");
const bcrypt = require("bcryptjs");

const isAdminReq = (req) => (req?.auth?.token || {}).admin === true;

// Helper для встановлення паролю (логіка з auth.js)
async function setClientPasswordHelper(clientId, password) {
  const hash = await bcrypt.hash(password, 10);
  const authDocRef = db.doc(`/artifacts/${APP_ID}/private/data/clientsAuth/${clientId}`);
  await authDocRef.set(
    {
      passwordHash: hash,
      code: String(clientId),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
  
  // Гарантуємо існування користувача з UID = clientId
  try {
    await auth.getUser(clientId);
  } catch {
    await auth.createUser({ uid: clientId });
  }
  
  // Встановлюємо custom claim clientCode
  try {
    await auth.setCustomUserClaims(clientId, { clientCode: String(clientId) });
  } catch (e) {
    logger.warn("setCustomUserClaims failed:", e?.message || e);
  }
}

/**
 * createClient - створити нового клієнта
 */
exports.createClient = onCall({ region: REGION, cors: true }, async (request) => {
  if (!isAdminReq(request)) throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");
  
  const { id, name, phone, email, address, priceType, priceMail, password } = validateData(schemas.createClient, request.data, "Client creation");

  // Перевірка унікальності ID
  const existingClient = await db.doc(`/artifacts/${APP_ID}/public/data/clients/${id}`).get();
  if (existingClient.exists) {
    throw new HttpsError("already-exists", `Клієнт з ID "${id}" вже існує.`);
  }

  // Перевірка унікальності телефону
  const existingPhone = await db.collection(`/artifacts/${APP_ID}/public/data/clients`).where("phone", "==", phone).limit(1).get();
  if (!existingPhone.empty) {
    throw new HttpsError("already-exists", `Клієнт з телефоном "${phone}" вже існує.`);
  }

  await db.doc(`/artifacts/${APP_ID}/public/data/clients/${id}`).set({
    id, name, phone, email: email || "", address: address || "", priceType: priceType || "роздріб",
    priceMail: priceMail === true,
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });

  if (password && password.trim()) {
    await setClientPasswordHelper(id, password);
  }

  return { success: true, message: `Клієнт ${name} (${id}) створений.` };
});

/**
 * updateClient - оновити існуючого клієнта
 */
exports.updateClient = onCall({ region: REGION, cors: true }, async (request) => {
  if (!isAdminReq(request)) throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");
  
  const { clientId, name, phone, email, address, priceType, priceMail, password } = validateData(schemas.updateClient, request.data, "Client update");

  const clientRef = db.doc(`/artifacts/${APP_ID}/public/data/clients/${clientId}`);
  const clientSnap = await clientRef.get();
  if (!clientSnap.exists) {
    throw new HttpsError("not-found", `Клієнт з ID "${clientId}" не знайдений.`);
  }

  // Перевірка унікальності телефону (якщо змінено)
  if (phone && phone !== clientSnap.data().phone) {
    const existingPhone = await db.collection(`/artifacts/${APP_ID}/public/data/clients`).where("phone", "==", phone).limit(1).get();
    if (!existingPhone.empty) {
      throw new HttpsError("already-exists", `Клієнт з телефоном "${phone}" вже існує.`);
    }
  }

  const updateData = {
    updatedAt: FieldValue.serverTimestamp(),
  };
  
  if (name !== undefined) updateData.name = name;
  if (phone !== undefined) updateData.phone = phone;
  if (email !== undefined) updateData.email = email || "";
  if (address !== undefined) updateData.address = address || "";
  if (priceType !== undefined) updateData.priceType = priceType;
  if (priceMail !== undefined) updateData.priceMail = priceMail === true;

  await clientRef.update(updateData);

  if (password && password.trim()) {
    await setClientPasswordHelper(clientId, password);
  }

  return { success: true, message: `Клієнт ${name || clientId} (${clientId}) оновлений.` };
});

/**
 * deleteClient - видалити клієнта
 */
exports.deleteClient = onCall({ region: REGION, cors: true }, async (request) => {
  if (!isAdminReq(request)) throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");
  
  const { clientId } = validateData(schemas.deleteClient, request.data, "Client deletion");
  
  const clientRef = db.doc(`/artifacts/${APP_ID}/public/data/clients/${clientId}`);
  const clientSnap = await clientRef.get();
  if (!clientSnap.exists) {
    throw new HttpsError("not-found", `Клієнт з ID "${clientId}" не знайдений.`);
  }
  
  // Видалення Auth користувача
  try {
    await auth.deleteUser(clientId);
  } catch (e) {
    // Якщо користувач не існує - це нормально
    if (e.code !== 'auth/user-not-found') {
      logger.warn(`Failed to delete auth user ${clientId}:`, e);
    }
  }
  
  // Видалення даних авторизації
  const authRef = db.doc(`/artifacts/${APP_ID}/private/data/clientsAuth/${clientId}`);
  try {
    await authRef.delete();
  } catch (e) {
    // Якщо документ не існує - це нормально
    logger.warn(`Failed to delete auth data for ${clientId}:`, e);
  }
  
  // Видалення документа клієнта
  await clientRef.delete();
  
  return { success: true, message: `Клієнт ${clientId} видалено.` };
});

/**
 * updateRegistrationRequestsCounter - оновити лічильник заявок
 */
async function updateRegistrationRequestsCounter() {
  const counterRef = db.doc(`/artifacts/${APP_ID}/public/meta/counters/registrationRequestsCount`);
  const counterSnap = await counterRef.get();
  const currentTotal = counterSnap.exists ? (counterSnap.data().total || 0) : 0;
  await counterRef.set({
    total: currentTotal + 1,
    updatedAt: FieldValue.serverTimestamp()
  }, { merge: true });
}

/**
 * decrementRegistrationRequestsCounter - зменшити лічильник заявок
 */
async function decrementRegistrationRequestsCounter() {
  const counterRef = db.doc(`/artifacts/${APP_ID}/public/meta/counters/registrationRequestsCount`);
  const counterSnap = await counterRef.get();
  const currentTotal = counterSnap.exists ? (counterSnap.data().total || 0) : 0;
  if (currentTotal > 0) {
    await counterRef.set({
      total: currentTotal - 1,
      updatedAt: FieldValue.serverTimestamp()
    }, { merge: true });
  }
}

/**
 * decrementRegistrationRequestsCounter - callable версія для виклику з фронтенду
 */
exports.decrementRegistrationRequestsCounter = onCall({ region: REGION, cors: true }, async (request) => {
  if (!isAdminReq(request)) throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");
  await decrementRegistrationRequestsCounter();
  return { success: true };
});

/**
 * submitRegistrationRequest - створити заявку на реєстрацію
 */
exports.submitRegistrationRequest = onCall({ 
  region: REGION, 
  cors: true,
  maxInstances: PUBLIC_RATE_LIMIT.maxInstances,
  concurrency: PUBLIC_RATE_LIMIT.concurrency
}, async (request) => {
  const { phone, name, email } = validateData(schemas.registrationRequest, request.data, "Registration request");
  
  // Перевірка, чи клієнт вже існує
  const existingClient = await db.collection(`/artifacts/${APP_ID}/public/data/clients`).where("phone", "==", phone).limit(1).get();
  if (!existingClient.empty) {
    throw new HttpsError("already-exists", "Клієнт з таким телефоном вже зареєстрований.");
  }
  
  // Перевірка, чи вже є pending заявка з таким телефоном
  const existingRequest = await db.collection(`/artifacts/${APP_ID}/public/data/registrationRequests`)
    .where("phone", "==", phone)
    .limit(1)
    .get();
  
  if (!existingRequest.empty) {
    throw new HttpsError("already-exists", "Заявка з таким телефоном вже існує.");
  }
  
  // Створюємо заявку
  const requestRef = db.collection(`/artifacts/${APP_ID}/public/data/registrationRequests`).doc();
  await requestRef.set({
    phone,
    name: name || "",
    email: email || "",
    type: "registration",
    createdAt: FieldValue.serverTimestamp(),
    requestId: requestRef.id
  });
  
  // Оновлюємо лічильник
  await updateRegistrationRequestsCounter();
  
  return { success: true, message: "Заявку на реєстрацію створено. Менеджер зв'яжеться з вами." };
});

/**
 * submitPasswordResetRequest - створити заявку на відновлення пароля
 */
exports.submitPasswordResetRequest = onCall({ 
  region: REGION, 
  cors: true,
  maxInstances: PUBLIC_RATE_LIMIT.maxInstances,
  concurrency: PUBLIC_RATE_LIMIT.concurrency
}, async (request) => {
  const { phone } = validateData(schemas.passwordResetRequest, request.data, "Password reset request");
  
  // Перевірка, чи клієнт існує
  const existingClient = await db.collection(`/artifacts/${APP_ID}/public/data/clients`).where("phone", "==", phone).limit(1).get();
  if (existingClient.empty) {
    throw new HttpsError("not-found", "Клієнт з таким телефоном не знайдений.");
  }
  
  // Перевірка, чи вже є pending заявка з таким телефоном
  const existingRequest = await db.collection(`/artifacts/${APP_ID}/public/data/registrationRequests`)
    .where("phone", "==", phone)
    .where("type", "==", "passwordReset")
    .limit(1)
    .get();
  
  if (!existingRequest.empty) {
    throw new HttpsError("already-exists", "Заявка на відновлення пароля вже існує.");
  }
  
  // Створюємо заявку
  const requestRef = db.collection(`/artifacts/${APP_ID}/public/data/registrationRequests`).doc();
  await requestRef.set({
    phone,
    type: "passwordReset",
    createdAt: FieldValue.serverTimestamp(),
    requestId: requestRef.id
  });
  
  // Оновлюємо лічильник
  await updateRegistrationRequestsCounter();
  
  return { success: true, message: "Заявку на відновлення пароля створено. Менеджер зв'яжеться з вами." };
});

/* ------------------------------ featured products ------------------------------ */
/**
 * addFeaturedProduct — додати товар до рекомендованих
 */
exports.addFeaturedProduct = onCall({ region: REGION, cors: true }, async (request) => {
  if (!request.auth?.token?.admin) {
    throw new HttpsError("permission-denied", "Потрібні права адміністратора.");
  }
  
  const { brand, id } = request.data || {};
  if (!brand || !id) {
    throw new HttpsError("invalid-argument", "brand та id обов'язкові.");
  }
  
  const featuredRef = db.doc(`/artifacts/${APP_ID}/public/data/featuredProducts/main`);
  const snap = await featuredRef.get();
  const items = snap.exists ? (snap.data().items || []) : [];
  
  // Перевірка, чи товар вже є
  const exists = items.some(item => item.brand === brand && item.id === id);
  if (exists) {
    throw new HttpsError("already-exists", "Товар вже в рекомендованих.");
  }

  let docId = null;
  const productsCol = db.collection(`/artifacts/${APP_ID}/public/data/products`);
  const productSnap = await productsCol
    .where("brand", "==", String(brand).trim())
    .where("id", "==", String(id).trim())
    .limit(1)
    .get();
  if (!productSnap.empty) {
    docId = productSnap.docs[0].id;
  }

  const entry = { brand, id, addedAt: Timestamp.now() };
  if (docId) entry.docId = docId;
  items.push(entry);
  await featuredRef.set({ items }, { merge: true });
  
  logger.info(`Featured product added: ${brand} ${id}`);
  return { success: true };
});

/**
 * removeFeaturedProduct — видалити товар з рекомендованих
 */
exports.removeFeaturedProduct = onCall({ region: REGION, cors: true }, async (request) => {
  if (!request.auth?.token?.admin) {
    throw new HttpsError("permission-denied", "Потрібні права адміністратора.");
  }
  
  const { brand, id } = request.data || {};
  if (!brand || !id) {
    throw new HttpsError("invalid-argument", "brand та id обов'язкові.");
  }
  
  const featuredRef = db.doc(`/artifacts/${APP_ID}/public/data/featuredProducts/main`);
  const snap = await featuredRef.get();
  if (!snap.exists) {
    return { success: true };
  }
  
  const items = (snap.data().items || []).filter(item => !(item.brand === brand && item.id === id));
  await featuredRef.set({ items }, { merge: true });
  
  logger.info(`Featured product removed: ${brand} ${id}`);
  return { success: true };
});

/* ------------------------------ misc ------------------------------ */
exports.test = onCall({ region: REGION, cors: true }, async () => {
  return { ok: true, at: new Date().toISOString(), appId: APP_ID, region: REGION };
});

// search
exports.searchProductsByArticle = require("./search").searchProductsByArticle;
exports.suggestMasterProducts = require("./search").suggestMasterProducts;
exports.searchCatalog = require("./search").searchCatalog;

// catalog index (розширений пошук запасного порталу)
exports.rebuildCatalogIndex = require("./catalogIndex").rebuildCatalogIndex;
exports.catalogIndexScheduler = require("./catalogIndex").catalogIndexScheduler;

// maintenance
exports.deleteAllProducts  = require("./maintenance").deleteAllProducts;
exports.clearBrandsCache   = require("./maintenance").clearBrandsCache;
exports.rebuildBrandsCache = require("./maintenance").rebuildBrandsCache;
exports.findBrandDuplicates= require("./maintenance").findBrandDuplicates;
exports.deleteAllSettlements = require("./maintenance").deleteAllSettlements;
exports.weeklyRebuildBrandsCache = require("./maintenance").weeklyRebuildBrandsCache;
exports.mergeBrands = require("./brandMerge").mergeBrands;
exports.undoBrandMerge = require("./brandMerge").undoBrandMerge;
exports.removeBrandSynonyms = require("./brandMerge").removeBrandSynonyms;
exports.pruneBrandSynonymsFromCache = require("./brandMerge").pruneBrandSynonymsFromCache;

// Compose other modules (auth / suppliers / ukrsklad / settlements)
try { Object.assign(exports, require("./auth")); } catch (e) { logger.warn("auth module not found", String(e)); }
try {
  const suppliers = require("./suppliers");
  const functionsOnly = { ...suppliers };
  delete functionsOnly.processAndSaveProducts;
  delete functionsOnly.recordPriceImport;
  Object.assign(exports, functionsOnly);
} catch (e) { logger.warn("suppliers module not found", String(e)); }
try { Object.assign(exports, require("./ukrsklad")); } catch (e) { logger.warn("ukrsklad module not found", String(e)); }
try { Object.assign(exports, require("./settlements")); } catch (e) { logger.warn("settlements module not found", String(e)); }
try { Object.assign(exports, require("./warehouse")); } catch (e) { logger.warn("warehouse module not found", String(e)); }
try { Object.assign(exports, require("./adminExport")); } catch (e) { logger.warn("adminExport module not found", String(e)); }
try { Object.assign(exports, require("./clientPriceList")); } catch (e) { logger.warn("clientPriceList module not found", String(e)); }
try { Object.assign(exports, require("./priceMail")); } catch (e) { logger.warn("priceMail module not found", String(e)); }
try { Object.assign(exports, require("./supplierMail")); } catch (e) { logger.warn("supplierMail module not found", String(e)); }
try { Object.assign(exports, require("./aiEnrichment")); } catch (e) { logger.warn("aiEnrichment module not found", String(e)); }
try { Object.assign(exports, require("./masterDataExcel")); } catch (e) { logger.warn("masterDataExcel module not found", String(e)); }
try { Object.assign(exports, require("./ukrIngest")); } catch (e) { logger.warn("ukrIngest module not found", String(e)); }
try { exports.settlementsTransferCheck = require("./settlementTransfer").settlementsTransferCheck; } catch (e) { logger.warn("settlementTransfer module not found", String(e)); }
try { exports.onOrderCountsSync = require("./orderCounts").onOrderCountsSync; } catch (e) { logger.warn("orderCounts module not found", String(e)); }
try { Object.assign(exports, require("./accounting")); } catch (e) { logger.warn("accounting module not found", String(e)); }
try { Object.assign(exports, require("./accountants")); } catch (e) { logger.warn("accountants module not found", String(e)); }
try {
  const reservations = require("./reservations");
  exports.onOrderReservationSync = reservations.onOrderReservationSync;
  exports.reconcileReservations = reservations.reconcileReservations;
} catch (e) { logger.warn("reservations module not found", String(e)); }
