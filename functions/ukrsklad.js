// functions/ukrsklad.js
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const iconv = require("iconv-lite");
const Papa = require("papaparse");
const { normalizeBrand, normalizeBrandKey, normalizeArticle, getProductMasterData, upsertProduct, removeProduct, db, FieldValue } = require("./shared");
const { markWarehousePriceListDirty } = require("./warehousePriceList");

const APP_ID = process.env.APP_ID || "embryo-project";
const REGION = process.env.FUNCTION_REGION || "europe-central2";

// --------- helpers ----------
const str = (v, max = 500) => {
  const s = (v ?? "").toString().trim();
  return max ? (s.length > max ? s.slice(0, max) : s) : s;
};
const num = (v) => (v == null || v === "" ? null : Number(String(v).replace(",", ".")));

// глибоке порівняння без updatedAt
const isEqual = (a, b) => {
  const skip = (o) => {
    if (!o || typeof o !== "object") return o;
    const { updatedAt, ...rest } = o;
    return JSON.parse(JSON.stringify(rest));
  };
  try {
    return JSON.stringify(skip(a)) === JSON.stringify(skip(b));
  } catch {
    return false;
  }
};

/** Підтягнути майстер-дані для товарів «Мій склад» з порожніми категоріями в каталозі (коли master-картка вже є). */
async function enrichMiySkladProductsFromMaster({
  db,
  getProductMasterData,
  upsertProduct,
  supplierNorm,
  publicProductsCol,
  supplierProductsCol,
}) {
  let enriched = 0;
  try {
    const linkSnap = await supplierProductsCol.where("supplier", "==", supplierNorm).get();
    const docIds = [...new Set(linkSnap.docs.map((d) => d.data().productDocId).filter(Boolean))];
    const CHUNK = 30;
    const CONCURRENCY = 12;

    const tryEnrichOne = async (snap) => {
      if (!snap.exists) return false;
      const p = snap.data();
      const cats = p.categories;
      const noCategories = cats == null || (Array.isArray(cats) && cats.length === 0);
      if (!noCategories) return false;
      const masterData = await getProductMasterData(p.brand, p.id);
      if (!masterData) return false;
      const offer = (p.offers || []).find((o) => o.supplier === supplierNorm);
      if (!offer) return false;
      await upsertProduct({
        supplier: supplierNorm,
        brand: p.brand,
        id: p.id,
        name: masterData.correctName || p.name,
        stock: offer.stock,
        publicPrices: offer.publicPrices || {},
        categories: masterData.categories ?? null,
        pack: masterData.pack ?? null,
        tolerances: masterData.tolerances ?? null,
        synonyms: Array.isArray(masterData.synonyms) ? masterData.synonyms : [],
        ukrSkladId: p.ukrSkladId,
        ukrSkladGroupId: p.ukrSkladGroupId,
        minStock: p.minStock,
        lastSupplier: p.lastSupplier,
      });
      enriched++;
      return true;
    };

    for (let i = 0; i < docIds.length; i += CHUNK) {
      const chunk = docIds.slice(i, i + CHUNK);
      const refs = chunk.map((id) => publicProductsCol.doc(id));
      const snaps = await db.getAll(...refs);

      for (let j = 0; j < snaps.length; j += CONCURRENCY) {
        const part = snaps.slice(j, j + CONCURRENCY);
        await Promise.allSettled(part.map((s) => tryEnrichOne(s)));
      }
    }

    logger.info("enrichMiySkladProductsFromMaster finished", { enriched, totalLinks: docIds.length });
  } catch (e) {
    logger.error("enrichMiySkladProductsFromMaster failed", { error: e.message, stack: e.stack });
    throw e;
  }
}

// --------- core sync logic ----------
async function performUkrSkladSync(forceSync = false) {
  try {
    logger.info("Starting SMART UkrSklad sync...");

      // твої константи
      const FOLDER_ID = "1iAKEi_ixZYwxz18t2BrFoOw85maFCclP";
      const FILENAME = "price_full.csv";

      const syncStateRef = db.doc(`/artifacts/${APP_ID}/public/meta/syncState/syncState`);
      // 1) знаходимо останній файл у папці
      const { google } = require("googleapis");
      const gauth = new google.auth.GoogleAuth({
        scopes: ["https://www.googleapis.com/auth/drive.readonly"],
      });
      const drive = google.drive({ version: "v3", auth: gauth });
      const res = await drive.files.list({
        q: `'${FOLDER_ID}' in parents AND name = '${FILENAME}' AND trashed = false`,
        fields: "files(id, name, modifiedTime)",
      });

      if (!res.data.files || res.data.files.length === 0) {
        logger.warn(`UkrSklad sync: File '${FILENAME}' not found on Google Drive.`);
        return;
      }

      const driveFile = res.data.files[0];
      const driveFileModifiedTime = new Date(driveFile.modifiedTime);

      // 2) перевіряємо, чи новіший файл (якщо не forceSync)
      if (!forceSync) {
        const syncStateSnap = await syncStateRef.get();
        if (syncStateSnap.exists) {
          const lastSyncTime = syncStateSnap.data().ukrSkladLastSyncTime?.toDate();
          if (lastSyncTime && driveFileModifiedTime <= lastSyncTime) {
            logger.info(`Skipping sync. File '${FILENAME}' is not new.`);
            return { skipped: true, message: "Файл не новіший за останню синхронізацію" };
          }
        }
      }

      // 3) читаємо CSV (cp1251, ';')
      const contentResp = await drive.files.get(
        { fileId: driveFile.id, alt: "media" },
        { responseType: "arraybuffer" }
      );
      const csvData = iconv.decode(Buffer.from(contentResp.data), "cp1251");
      const parsedCsv = Papa.parse(csvData, { header: true, skipEmptyLines: true, delimiter: ";" });
      const rows = parsedCsv.data;

      const publicProductsCol = db.collection(`/artifacts/${APP_ID}/public/data/products`);
      const supplierProductsCol = db.collection(`/artifacts/${APP_ID}/public/data/supplierProducts`);
      const supplierNorm = "Мій склад";

      // 4) Нормалізація та збір ключів (оптимізація)
      const normalizedProductKeys = new Set(); // brand-article (канонічний)
      const rowsToProcess = []; // Зберігаємо нормалізовані дані для обробки
      const uniqueMasterDataKeys = new Set(); // для батч-завантаження masterData

      for (const row of rows) {
        const brandRaw = str((row["brand"] || "N/A").trim());
        const idRaw = row["code"] || "";
        if (!idRaw || !brandRaw || brandRaw === "N/A") continue;

        const normalizedBrand = await normalizeBrand(brandRaw);
        const normalizedArticle = normalizeArticle(idRaw);
        if (!normalizedBrand || !normalizedArticle) continue;

        const productKey = `${normalizedBrand}-${normalizedArticle}`;
        normalizedProductKeys.add(productKey);
        
        // Збираємо унікальні ключі для masterData
        uniqueMasterDataKeys.add(`${normalizeBrandKey(normalizedBrand)}__${normalizedArticle}`);
        
        rowsToProcess.push({ 
          row, 
          normalizedBrand, 
          normalizedArticle, 
          productKey,
          brandRaw,
          idRaw
        });
      }

      // 5) Батч-завантаження masterData для унікальних ключів
      const masterDataMap = new Map();
      for (const key of uniqueMasterDataKeys) {
        const sep = key.lastIndexOf("__");
        if (sep <= 0) continue;
        const brandForLookup = key.slice(0, sep);
        const articlePart = key.slice(sep + 2);
        const masterData = await getProductMasterData(brandForLookup, articlePart);
        if (masterData) {
          masterDataMap.set(key, masterData);
        }
      }

      // 6) Завантаження існуючих пропозицій через supplierProducts
      const supplierProductsSnap = await supplierProductsCol
        .where("supplier", "==", supplierNorm)
        .get();
      
      const existingMap = new Map(); // canonicalKey → { productDocId, data }
      const toRemoveList = []; // для cleanup
      
      // Розділяємо на ті, що є в CSV (для читання) та ті, що відсутні (для видалення)
      const productDocIdsToRead = [];
      supplierProductsSnap.forEach(doc => {
        const data = doc.data();
        const productKey = data.productKey;
        // збираємо docIds для читання; ключ нормалізуємо пізніше за канонічним brand/article із продукту
          productDocIdsToRead.push(data.productDocId);
        // зберігаємо raw key на випадок, якщо продукт не знайдеться (можливе видалення)
        toRemoveList.push({ productKey, productDocId: data.productDocId });
      });
      
      // Читаємо товари батчами по 30
      const READ_CHUNK = 30;
      for (let i = 0; i < productDocIdsToRead.length; i += READ_CHUNK) {
        const part = productDocIdsToRead.slice(i, i + READ_CHUNK);
        const productsSnap = await publicProductsCol
          .where("__name__", "in", part)
          .get();
        
        productsSnap.forEach(doc => {
          const data = doc.data();
          // Використовуємо canonical поля якщо є, інакше fallback до brand-id
          const canonicalBrand = data.canonicalBrand || data.brand;
          const canonicalArticle = data.canonicalArticle || data.id;
          const canonicalKey = `${canonicalBrand}-${canonicalArticle}`;
          existingMap.set(canonicalKey, { productDocId: doc.id, data });
        });
      }

      // 7) Підготовка операцій для upsert
      const operationsToUpsert = [];

      // Реальні docId, записані з цього прайсу (mark-and-sweep по docId, а не по
      // реконструйованому ключу) — усуває «чергування присутності» товару в базі.
      const keptDocIds = new Set();

      for (const { row, normalizedBrand, normalizedArticle, productKey, brandRaw, idRaw } of rowsToProcess) {
        try {
          const stock = num(row["amount"]) ?? 0;
        const publicPrices = {
          "роздріб": num(row["price_retail"]),
          "ціна опт": num(row["price_wholesale"]),
          "ціна 1": num(row["price_special_1"]),
          "ціна 2": num(row["price_special_2"]),
          "ціна 3": num(row["price_special_3"]),
        };

          // Отримуємо masterData з кешу
          const masterDataKey = `${normalizeBrandKey(normalizedBrand)}__${normalizedArticle}`;
          const masterData = masterDataMap.get(masterDataKey);
          
          // Канонічні значення (якщо masterData знайдені по синоніму)
          const canonicalArticle = masterData ? normalizeArticle(masterData.id) : normalizedArticle;
          const canonicalBrand   = masterData?.brand ? masterData.brand : normalizedBrand;
          const idToUse          = masterData ? masterData.id : idRaw; // id залишається істина, але беремо канонічний, якщо він є
          const canonicalKey = `${canonicalBrand}-${canonicalArticle}`;

          // Якщо stock <= 0 — записуємо як 0 (не видаляємо)
          const finalStock = stock <= 0 ? 0 : stock;

          // Обробка pack (тільки якщо немає masterData)
          const pack = masterData ? null : (() => {
            const raw = String(row["Pack"] || "").trim();
            const match = raw.match(/\d+[.,]?\d*/);
            if (!match) return null;
            const normalized = match[0].replace(",", ".");
            const packNum = parseFloat(normalized);
            return isNaN(packNum) ? null : String(packNum);
          })();

          // Зчитуємо останнього постачальника з CSV
          const lastSupplierFromCsv = str(row["supplier"] || row["постачальник"] || "");

          operationsToUpsert.push({
            supplier: supplierNorm,
            normalizedBrand,
            normalizedArticle,
            canonicalBrand,
            canonicalArticle,
            rawId: idToUse,
            name: masterData?.correctName || str(row["name"] || ""),
            stock: finalStock,
            publicPrices,
            categories: masterData?.categories || null, // Завжди з masterData, не парсити з CSV
            pack: masterData?.pack || pack,
            tolerances: masterData?.tolerances || null,
            synonyms: masterData?.synonyms || [],
            ukrSkladId: str(row["id"] || row["ID"] || ""),
            ukrSkladGroupId: str(row["group_id"]),
            minStock: num(row["minimum"]),
            lastSupplier: lastSupplierFromCsv, // Останній постачальник з CSV
            productKey: canonicalKey
          });
        } catch (e) {
          logger.error("Row preparation failed", { 
            error: String(e), 
            stack: e.stack,
            productKey,
            supplier: supplierNorm
          });
        }
      }

      // 8) Батч-виконання upsert з обмеженням concurrency
      const CONCURRENCY_LIMIT = 15;
      
      logger.info("performUkrSkladSync: starting batch upsert", { 
        toUpsert: operationsToUpsert.length,
        supplier: supplierNorm
      });

      // Обробка upsert батчами
      for (let i = 0; i < operationsToUpsert.length; i += CONCURRENCY_LIMIT) {
        const batch = operationsToUpsert.slice(i, i + CONCURRENCY_LIMIT);
        const promises = batch.map(async (op) => {
          try {
            const docId = await upsertProduct({
              supplier: op.supplier,
              brand: op.canonicalBrand,        // формуємо docId за канонічним brand
              id: op.rawId,                    // тут вже канонічний id, якщо masterData знайдені
              name: op.name,
              stock: op.stock,
              publicPrices: op.publicPrices,
              categories: op.categories,
              pack: op.pack,
              tolerances: op.tolerances,
              synonyms: op.synonyms,
              ukrSkladId: op.ukrSkladId,
              ukrSkladGroupId: op.ukrSkladGroupId,
              minStock: op.minStock,
              lastSupplier: op.lastSupplier // Останній постачальник з CSV
            });
            return { success: true, docId };
          } catch (e) {
            logger.error("Upsert failed", { productKey: op.productKey, error: e.message });
            return { success: false, productKey: op.productKey, error: e.message };
          }
        });
        
        const results = await Promise.allSettled(promises);
        for (const r of results) {
          if (r.status === "fulfilled" && r.value?.docId) {
            keptDocIds.add(r.value.docId);
          }
        }
      }

      await enrichMiySkladProductsFromMaster({
        db,
        getProductMasterData,
        upsertProduct,
        supplierNorm,
        publicProductsCol,
        supplierProductsCol,
      });

      // 9) Cleanup: видаляємо пропозиції «Мій склад», яких немає в новому прайсі.
      // Звіряємо за реальним productDocId — щойно записані товари (keptDocIds) лишаються.
      const operationsToRemove = toRemoveList.filter(
        ({ productDocId }) => productDocId && !keptDocIds.has(productDocId)
      );

      logger.info("performUkrSkladSync: starting cleanup", {
        toRemove: operationsToRemove.length,
        supplier: supplierNorm
      });

      for (let i = 0; i < operationsToRemove.length; i += CONCURRENCY_LIMIT) {
        const batch = operationsToRemove.slice(i, i + CONCURRENCY_LIMIT);
        const promises = batch.map(async (op) => {
          try {
            const productDoc = await publicProductsCol.doc(op.productDocId).get();
            if (!productDoc.exists) {
              return { success: true, skipped: true };
            }
            
            const data = productDoc.data();
            const hasOffer = data.offers?.some(o => o.supplier === supplierNorm);
            if (!hasOffer) {
              return { success: true, skipped: true };
            }
            
            await removeProduct({
              supplier: supplierNorm,
              id: data.id,
              brand: data.brand
            });
            return { success: true };
          } catch (e) {
            logger.warn("Remove failed", { productDocId: op.productDocId, error: e.message });
            return { success: false, error: e.message };
          }
        });
        
        await Promise.allSettled(promises);
      }

      // 10) Оновлюємо syncState
      await syncStateRef.set(
        { ukrSkladLastSyncTime: driveFileModifiedTime, lastAttemptAt: FieldValue.serverTimestamp() },
        { merge: true }
      );

      logger.info("SMART UkrSklad sync finished successfully (with private costs).");
      try {
        await markWarehousePriceListDirty();
      } catch (e) {
        logger.warn("warehouse price list dirty mark failed", { message: e.message });
      }
      return { success: true, message: "Синхронізація завершена успішно" };
    } catch (e) {
      logger.error("SMART UkrSklad sync error:", e);
      throw e;
    }
}

// --------- currency rates sync ----------
async function syncCurrencyRates(force = false) {
  try {
    logger.info("Starting currency rates sync...", { force: !!force });
    
    const FOLDER_ID = "1iAKEi_ixZYwxz18t2BrFoOw85maFCclP";
    const FILENAME = "currency.csv";
    
    const currencyRatesRef = db.doc(`/artifacts/${APP_ID}/public/meta/currencyRates/uahToEur`);
    
    // 1) Знаходимо файл у папці
    const { google } = require("googleapis");
    const gauth = new google.auth.GoogleAuth({
      scopes: ["https://www.googleapis.com/auth/drive.readonly"],
    });
    const drive = google.drive({ version: "v3", auth: gauth });
    const res = await drive.files.list({
      q: `'${FOLDER_ID}' in parents AND name = '${FILENAME}' AND trashed = false`,
      fields: "files(id, name, modifiedTime)",
    });
    
    if (!res.data.files || res.data.files.length === 0) {
      logger.warn(`Currency sync: File '${FILENAME}' not found on Google Drive.`);
      return { success: false, message: `Файл ${FILENAME} не знайдено` };
    }
    
    const driveFile = res.data.files[0];
    const driveFileModifiedTime = new Date(driveFile.modifiedTime);
    
    // 2) Читаємо CSV (cp1251, ';') — щодня, навіть якщо mtime на Drive не змінився
    const contentResp = await drive.files.get(
      { fileId: driveFile.id, alt: "media" },
      { responseType: "arraybuffer" }
    );
    const csvData = iconv.decode(Buffer.from(contentResp.data), "cp1251");
    const parsedCsv = Papa.parse(csvData, {
      header: true,
      delimiter: ";",
      skipEmptyLines: true,
    });
    
    // 3) Знаходимо рядок з id=2 (UAH) та беремо rate
    const uahRow = parsedCsv.data.find(row => String(row.id || "").trim() === "2");
    if (!uahRow || !uahRow.rate) {
      logger.warn("Currency sync: UAH row (id=2) not found or rate is missing.");
      return { success: false, message: "У CSV немає рядка UAH (id=2)" };
    }
    
    const rate = num(uahRow.rate);
    if (!rate || rate <= 0) {
      logger.warn(`Currency sync: Invalid rate value: ${uahRow.rate}`);
      return { success: false, message: `Некоректний курс: ${uahRow.rate}` };
    }

    const currencyRatesSnap = await currencyRatesRef.get();
    const previous = currencyRatesSnap.exists ? Number(currencyRatesSnap.data().rate) || null : null;
    if (!force && previous != null && Math.abs(previous - rate) < 1e-9) {
      logger.info(`Currency sync: rate unchanged (${rate}).`);
      return { skipped: true, rate, previous };
    }
    
    // 4) Зберігаємо курс в Firestore
    await currencyRatesRef.set({
      rate: rate,
      updatedAt: FieldValue.serverTimestamp(),
      sourceFile: FILENAME,
      lastSyncTime: driveFileModifiedTime,
    }, { merge: true });
    
    logger.info(`Currency sync finished. UAH to EUR rate: ${rate}`, { previous });
    return { success: true, rate, previous };
  } catch (e) {
    logger.error("Currency sync error:", e);
    throw e;
  }
}

// --------- scheduled sync ----------
// Scheduled sync для курсів валют (раз на день о 08:00)
exports.currencyRatesSync = onSchedule(
  {
    schedule: "0 8 * * *", // 08:00 щодня
    timeZone: "Europe/Kyiv",
    region: REGION,
  },
  async () => {
    try {
      // Якщо курс пише локальний агент (ukrIngest/currencyRates) — Drive CSV не чіпаємо.
      // Агент виставляє currencyRatesSource, раніший прийом — currencySource.
      const stateSnap = await db.doc(`/artifacts/${APP_ID}/public/meta/syncState/syncState`).get();
      const source = stateSnap.exists ? stateSnap.data() : {};
      if (source.currencyRatesSource === "agent" || source.currencySource === "agent") {
        logger.info("currencyRatesSync: пропущено - курс синхронізує локальний агент");
        return;
      }
      await syncCurrencyRates(false);
    } catch (e) {
      logger.error("currencyRatesSync error:", e);
    }
  }
);

exports.triggerCurrencyRatesSync = onCall(
  {
    region: REGION,
    cors: true,
    timeoutSeconds: 120,
    memory: "256MiB",
  },
  async (request) => {
    if (!request.auth?.token?.admin) {
      throw new HttpsError("permission-denied", "Тільки для адмінів");
    }
    try {
      return await syncCurrencyRates(request.data?.force !== false);
    } catch (e) {
      logger.error("Manual currency sync error:", e);
      throw new HttpsError("internal", e.message || "Помилка синхронізації курсу");
    }
  }
);

exports.ukrSkladSync = onSchedule(
  { 
    schedule: "0 9-17/2 * * *", // Кожні 2 години з 9 до 17 (9, 11, 13, 15, 17), усі дні тижня
    timeZone: "Europe/Kyiv", 
    region: REGION,
    maxInstances: 1,  // Обмеження: тільки один екземпляр одночасно
    timeoutSeconds: 540,
    memory: "512MiB"
  },
  async () => {
    try {
      // Прапорець переходу на локальний агент (ukrIngest/productsMain): тоді CSV із Google Drive
      // за розкладом не читаємо, щоб два канали не перезаписували один одного.
      // Ручний triggerUkrSkladSync лишається резервним каналом.
      const stateSnap = await db.doc(`/artifacts/${APP_ID}/public/meta/syncState/syncState`).get();
      if (stateSnap.exists && stateSnap.data().mainSyncSource === "agent") {
        logger.info("ukrSkladSync: пропущено - основний склад синхронізує локальний агент (mainSyncSource=agent)");
        return;
      }
      await performUkrSkladSync(false);
    } catch (e) {
      logger.error("Scheduled ukrSkladSync failed:", e);
    }
  }
);

// --------- callable function for manual trigger ----------
exports.triggerUkrSkladSync = onCall({ 
  region: REGION, 
  cors: true,
  timeoutSeconds: 3600,  // 60 хвилин (максимум для callable)
  memory: "512MiB",
  maxInstances: 1
}, async (request) => {
  // Перевірка прав адміна
  if (!request.auth?.token?.admin) {
    throw new HttpsError("permission-denied", "Тільки для адмінів");
  }
  
  const forceSync = request.data?.force === true;
  
  try {
    const result = await performUkrSkladSync(forceSync);
    return result || { success: true, message: "Синхронізація завершена" };
  } catch (e) {
    logger.error("Manual UkrSklad sync error:", e);
    throw new HttpsError("internal", e.message || "Помилка синхронізації");
  }
});
