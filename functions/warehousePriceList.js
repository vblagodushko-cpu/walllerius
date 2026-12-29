// Генерація і оновлення стабільних CSV-прайсів складу.
const logger = require("firebase-functions/logger");
const crypto = require("crypto");
const Papa = require("papaparse");
const admin = require("firebase-admin");
const { Timestamp } = require("firebase-admin/firestore");
const {
  db, APP_ID, FieldValue,
} = require("./shared");

const storage = admin.storage();
const VALID_PRICE_TYPES = ["роздріб", "ціна 1", "ціна 2", "ціна 3", "ціна опт"];
const WAREHOUSE_CSV_HEADER = ["brand", "id", "name", "stock", "price"];
const REFRESH_LOCK_MS = 3 * 60 * 1000;
const UTF8_BOM = "\uFEFF";

function refreshStateRef() {
  return db.doc(`/artifacts/${APP_ID}/private/data/warehousePriceListRefresh/state`);
}

async function getWarehouseProducts() {
  const productsCol = db.collection(`/artifacts/${APP_ID}/public/data/products`);
  // Офер «Мій склад» мають лише товари з ukrSkladId (синк ставить його разом з офером;
  // покриття перевірено: 1027 з оферем = 1027 з ukrSkladId). Один where, без складеного індексу.
  const snapshot = await productsCol.where("ukrSkladId", ">", "").get();
  logger.info("getWarehouseProducts: read", { docs: snapshot.size });

  const products = [];
  snapshot.forEach((doc) => {
    const data = doc.data();
    const offer = data.offers?.find((o) => o.supplier === "Мій склад");
    if (offer && (offer.stock || 0) > 0) {
      products.push({
        id: doc.id,
        ...data,
        offer,
      });
    }
  });

  return products;
}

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

async function loadClientPricingContext(clientCode) {
  const clientAuthCol = db.collection(`/artifacts/${APP_ID}/private/data/clientsAuth`);
  const clientSnap = await clientAuthCol.where("code", "==", String(clientCode).trim()).limit(1).get();

  if (clientSnap.empty) {
    return null;
  }

  const clientId = clientSnap.docs[0].id;
  const base = `/artifacts/${APP_ID}/public/data`;
  const [profileSnap, rulesSnap] = await db.getAll(
    db.doc(`${base}/clients/${clientId}`),
    db.doc(`${base}/clientPricingRules/${clientId}`)
  );

  const fromProfile = profileSnap.exists ? profileSnap.data()?.priceType : null;
  const priceType = VALID_PRICE_TYPES.includes(fromProfile) ? fromProfile : "роздріб";

  return {
    clientId,
    priceType,
    rules: rulesSnap.exists ? normalizeClientRules(rulesSnap.data()) : null,
  };
}

function findRule(pricingRules, type, brand, id, supplier) {
  if (!pricingRules || !pricingRules.rules || !Array.isArray(pricingRules.rules)) {
    return null;
  }

  for (const rule of pricingRules.rules) {
    if (rule.type === "product" && rule.brand === brand && rule.id === id) {
      return rule;
    }
    if (rule.type === "brand" && rule.brand === brand) {
      return rule;
    }
    if (rule.type === "supplier" && rule.supplier === supplier) {
      return rule;
    }
  }
  return null;
}

function calculatePriceWithRules(product, offer, pricingRules, defaultPriceGroup) {
  if (!offer || !offer.publicPrices) {
    return {
      price: 0,
      priceGroup: defaultPriceGroup || "роздріб",
      defaultPriceGroup: defaultPriceGroup || "роздріб",
      hasAdjustment: false,
    };
  }

  let priceGroup = defaultPriceGroup || "роздріб";
  let adjustment = 0;
  let hasRuleAdjustment = false;

  if (pricingRules && pricingRules.rules) {
    const productRule = findRule(pricingRules, "product", product.brand, product.id, null);
    if (productRule) {
      priceGroup = productRule.priceGroup;
      adjustment = Number(productRule.adjustment || 0);
      hasRuleAdjustment = adjustment !== 0;
    } else {
      const brandRule = findRule(pricingRules, "brand", product.brand, null, null);
      if (brandRule) {
        priceGroup = brandRule.priceGroup;
        adjustment = Number(brandRule.adjustment || 0);
        hasRuleAdjustment = adjustment !== 0;
      } else {
        const supplierRule = findRule(pricingRules, "supplier", null, null, offer.supplier);
        if (supplierRule) {
          priceGroup = supplierRule.priceGroup;
          adjustment = Number(supplierRule.adjustment || 0);
          hasRuleAdjustment = adjustment !== 0;
        }
      }
    }
  }

  let basePrice = offer.publicPrices[priceGroup];
  if (!basePrice || basePrice <= 0) {
    basePrice = offer.publicPrices.роздріб;
    if (!basePrice || basePrice <= 0) {
      return {
        price: 0,
        priceGroup: defaultPriceGroup || "роздріб",
        defaultPriceGroup: defaultPriceGroup || "роздріб",
        hasAdjustment: false,
      };
    }
  }

  let price = basePrice;
  price = price * (1 + adjustment / 100);

  let hasGlobalAdjustment = false;
  if (pricingRules) {
    const globalAdjustment = Number(pricingRules.globalAdjustment || 0);
    if (globalAdjustment !== 0) {
      price = price * (1 + globalAdjustment / 100);
      hasGlobalAdjustment = true;
    }
  }

  const finalPrice = Math.ceil(price * 100) / 100;
  const hasAdjustment = hasRuleAdjustment || hasGlobalAdjustment;

  return {
    price: finalPrice,
    priceGroup,
    defaultPriceGroup: defaultPriceGroup || "роздріб",
    hasAdjustment,
  };
}

function roundPrice(price) {
  return Math.round(price * 100) / 100;
}

function warehouseStandardPrice(offer, priceType) {
  return Number(offer?.publicPrices?.[priceType]) || 0;
}

async function generateCsvFromProducts(products, priceType, clientCode, clientContext) {
  const rows = [WAREHOUSE_CSV_HEADER];

  for (const product of products) {
    const offer = product.offers?.find((o) => o.supplier === "Мій склад") || product.offer;
    if (!offer || !offer.publicPrices) continue;

    const stock = offer.stock || 0;
    if (stock <= 0) continue;

    let price = 0;
    if (clientCode && clientContext) {
      const priceResult = calculatePriceWithRules(
        { brand: product.brand, id: product.id },
        offer,
        clientContext.rules,
        clientContext.priceType
      );
      price = priceResult.price;
    } else if (priceType) {
      price = warehouseStandardPrice(offer, priceType);
    }

    if (price <= 0) continue;

    rows.push([
      product.brand || "",
      product.id || "",
      product.name || "",
      String(stock),
      String(roundPrice(price)),
    ]);
  }

  const csv = Papa.unparse(rows, {
    header: false,
    delimiter: ",",
    quoteChar: '"',
    escapeChar: '"',
    quotes: true,
    quoteHeaders: true,
  });

  return UTF8_BOM + csv;
}

async function savePublicCsv(file, csvContent) {
  await file.save(csvContent, {
    resumable: false,
    predefinedAcl: "publicRead",
    metadata: {
      contentType: "text/csv; charset=utf-8",
      cacheControl: "public, max-age=60",
    },
  });
  try {
    await file.makePublic();
  } catch (e) {
    logger.warn("makePublic after save failed", { name: file.name, error: e.message });
  }
}

function newPriceListToken() {
  return crypto.randomBytes(16).toString("hex");
}

async function markWarehousePriceListDirty() {
  await refreshStateRef().set(
    {
      dirty: true,
      dirtyAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

function dirtyAtMillis(value) {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (value instanceof Date) return value.getTime();
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

async function refreshActiveWarehousePriceLists({ reason = "manual" } = {}) {
  const stateRef = refreshStateRef();
  const startedAtMs = Date.now();

  const lock = await db.runTransaction(async (tx) => {
    const snap = await tx.get(stateRef);
    const data = snap.exists ? snap.data() || {} : {};
    const lockUntil = dirtyAtMillis(data.lockUntil);
    if (data.running && lockUntil > startedAtMs) {
      return { acquired: false };
    }
    tx.set(
      stateRef,
      {
        running: true,
        lockUntil: Timestamp.fromMillis(startedAtMs + REFRESH_LOCK_MS),
        startedAt: FieldValue.serverTimestamp(),
        reason,
      },
      { merge: true }
    );
    return { acquired: true, dirtyAtMs: dirtyAtMillis(data.dirtyAt) };
  });

  if (!lock.acquired) {
    logger.info("warehouse price list refresh skipped: already running", { reason });
    return { skipped: true, reason: "running" };
  }

  try {
    const urlsCol = db.collection(`/artifacts/${APP_ID}/public/data/warehousePriceListUrls`);
    const activeUrls = await urlsCol.where("isActive", "==", true).get();
    const products = activeUrls.empty ? [] : await getWarehouseProducts();
    const bucket = storage.bucket();
    let updated = 0;

    for (const doc of activeUrls.docs) {
      const urlData = doc.data() || {};
      const { priceType, clientCode, filePath, token } = urlData;
      if (!filePath) {
        logger.warn(`Skipping URL ${token}: no filePath`);
        continue;
      }

      let clientContext = null;
      if (clientCode) {
        clientContext = await loadClientPricingContext(clientCode);
        if (!clientContext) {
          logger.warn(`Client ${clientCode} not found, skipping URL ${token}`);
          continue;
        }
      }

      const csvContent = await generateCsvFromProducts(products, priceType, clientCode, clientContext);
      await savePublicCsv(bucket.file(filePath), csvContent);
      await doc.ref.update({ lastUpdated: FieldValue.serverTimestamp() });
      updated += 1;
      logger.info(`Updated warehouse price list: ${token}`);
    }

    await db.runTransaction(async (tx) => {
      const snap = await tx.get(stateRef);
      const data = snap.exists ? snap.data() || {} : {};
      const dirtyAtMs = dirtyAtMillis(data.dirtyAt);
      const stillDirty = dirtyAtMs > (lock.dirtyAtMs || 0);
      tx.set(
        stateRef,
        {
          running: false,
          lockUntil: Timestamp.fromMillis(0),
          dirty: stillDirty,
          lastFinishedAt: FieldValue.serverTimestamp(),
          lastReason: reason,
          lastUpdatedUrls: updated,
        },
        { merge: true }
      );
    });

    logger.info("warehouse price list refresh finished", {
      reason,
      urls: activeUrls.size,
      updated,
      products: products.length,
    });
    return { skipped: false, updated, urls: activeUrls.size, products: products.length };
  } catch (e) {
    await stateRef.set(
      {
        running: false,
        lockUntil: Timestamp.fromMillis(0),
        dirty: true,
        lastError: String(e.message || e).slice(0, 300),
      },
      { merge: true }
    );
    throw e;
  }
}

async function catchUpWarehousePriceLists() {
  const snap = await refreshStateRef().get();
  if (!snap.exists || snap.data()?.dirty !== true) {
    return { skipped: true, reason: "clean" };
  }
  return refreshActiveWarehousePriceLists({ reason: "catchup" });
}

module.exports = {
  VALID_PRICE_TYPES,
  getWarehouseProducts,
  loadClientPricingContext,
  generateCsvFromProducts,
  savePublicCsv,
  newPriceListToken,
  markWarehousePriceListDirty,
  refreshActiveWarehousePriceLists,
  catchUpWarehousePriceLists,
  warehouseStandardPrice,
};
