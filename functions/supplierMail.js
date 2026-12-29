/**
 * Збір прайсів постачальників з пошти.
 * IMAP тієї самої скриньки, що шле клієнтські прайси. Листи не позначаються прочитаними.
 */
const crypto = require("crypto");
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { defineSecret } = require("firebase-functions/params");
const logger = require("firebase-functions/logger");
const { ImapFlow } = require("imapflow");
const { simpleParser } = require("mailparser");
const ExcelJS = require("exceljs");
const Papa = require("papaparse");
const { FieldValue } = require("firebase-admin/firestore");
const { db, APP_ID, isAdminReq } = require("./shared");
const { processAndSaveProducts, recordPriceImport } = require("./suppliers");
const {
  buildBrandIndex,
  normalizeArticleId,
  resolveImportBrand,
} = require("./supplierPriceParse");

const REGION = process.env.FUNCTION_REGION || "europe-central2";
const MAIL_LOGIN = defineSecret("MAIL_LOGIN");
const MAIL_PASS = defineSecret("MAIL_PASS");
const PREVIEW_ROWS = 40;
const DEFAULT_MAIL_SCHEDULE = "0 8 * * 1-5";

function kyivWallClock(date = new Date()) {
  return new Date(date.toLocaleString("en-US", { timeZone: "Europe/Kyiv" }));
}

function mailScheduleDue(schedule, lastUpdateTime, now = new Date()) {
  const nowKyiv = kyivWallClock(now);
  if (lastUpdateTime) {
    const lastUpdate = lastUpdateTime.toDate ? lastUpdateTime.toDate() : new Date(lastUpdateTime);
    const lastKyiv = kyivWallClock(lastUpdate);
    if (nowKyiv.toISOString().slice(0, 10) === lastKyiv.toISOString().slice(0, 10)) return false;
  }

  const parts = String(schedule || DEFAULT_MAIL_SCHEDULE).trim().split(/\s+/);
  if (parts.length < 5) return false;
  const minute = Number(parts[0]);
  const hour = Number(parts[1]);
  const days = parts[4];
  if (!Number.isInteger(minute) || !Number.isInteger(hour)) return false;

  const dayOfWeek = nowKyiv.getDay();
  let dayMatch = false;
  if (days === "*") dayMatch = true;
  else if (days.includes("-")) {
    const [start, end] = days.split("-").map(Number);
    dayMatch = dayOfWeek >= start && dayOfWeek <= end;
  } else if (days.includes(",")) {
    dayMatch = days.split(",").map(Number).includes(dayOfWeek);
  } else {
    dayMatch = Number(days) === dayOfWeek;
  }
  if (!dayMatch) return false;

  const scheduled = new Date(nowKyiv);
  scheduled.setHours(hour, minute, 0, 0);
  const windowEnd = new Date(scheduled.getTime() + 60 * 60 * 1000);
  return nowKyiv >= scheduled && nowKyiv < windowEnd;
}

function seenRef(messageId) {
  const id = crypto.createHash("sha256").update(String(messageId)).digest("hex").slice(0, 40);
  return db.doc(`/artifacts/${APP_ID}/private/data/supplierMailSeen/${id}`);
}

function cellText(value) {
  if (value == null) return "";
  if (typeof value === "object") {
    if (value.text) return String(value.text);
    if (value.result != null) return String(value.result);
    if (value instanceof Date) return value.toISOString().slice(0, 10);
  }
  return String(value);
}

async function rowsFromXlsx(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const sheet = wb.worksheets[0];
  if (!sheet) return [];
  const rows = [];
  const lastRow = sheet.rowCount || 0;
  for (let rowNumber = 1; rowNumber <= lastRow; rowNumber += 1) {
    const raw = sheet.getRow(rowNumber).values || [];
    const values = [];
    for (let col = 1; col < raw.length; col += 1) values.push(cellText(raw[col]));
    rows.push(values);
  }
  return rows;
}

function rowsFromCsv(buffer) {
  const text = buffer.toString("utf8");
  const parsed = Papa.parse(text, { header: false, skipEmptyLines: "greedy" });
  return (parsed.data || []).map((row) => (Array.isArray(row) ? row.map((cell) => cellText(cell)) : []));
}

async function rowsFromAttachment(file) {
  const name = String(file.filename || "").toLowerCase();
  if (name.endsWith(".csv")) return rowsFromCsv(file.content);
  if (name.endsWith(".xlsx")) return rowsFromXlsx(file.content);
  return null;
}

function pickAttachment(parsed) {
  const files = parsed.attachments || [];
  return files.find((file) => {
    const name = String(file.filename || "").toLowerCase();
    return name.endsWith(".xlsx") || name.endsWith(".csv");
  }) || null;
}

function toNumber(value) {
  const str = String(value ?? "").replace(",", ".").trim();
  const direct = Number(str);
  if (Number.isFinite(direct)) return direct;
  const match = str.match(/-?\d+(\.\d+)?/);
  return match ? Number(match[0]) : 0;
}

function toInt(value) {
  const match = String(value ?? "").match(/-?\d+/);
  return match ? parseInt(match[0], 10) : 0;
}

function productsFromSheet(allRows, config, brandIndex) {
  const start = Math.max(0, Number(config.startRow) || 0);
  const body = allRows.slice(start + 1);
  const products = [];
  let skipped = 0;
  for (const row of body) {
    const name = String(row[config.nameIdx] ?? "").trim();
    const brand = resolveImportBrand({
      brandFromName: config.brandFromName === true,
      brandCell: row[config.brandIdx],
      name,
      brandIndex,
    });
    const id = normalizeArticleId(row[config.idIdx], config.ignoreArticleParens === true);
    const stock = toInt(row[config.stockIdx]);
    const price = toNumber(row[config.priceIdx]);
    if (!brand || !id || price <= 0 || stock <= 0) {
      skipped += 1;
      continue;
    }
    products.push({ brand, id, name, stock, price });
  }
  return { products, skipped };
}

function validConfig(config) {
  if (!config) return false;
  const columnsOk = ["idIdx", "nameIdx", "stockIdx", "priceIdx"].every((key) => Number.isInteger(Number(config[key])));
  if (!columnsOk) return false;
  if (config.brandFromName === true) return true;
  return Number.isInteger(Number(config.brandIdx));
}

function readImportConfig(config) {
  return {
    startRow: Number(config.startRow) || 0,
    brandIdx: Number.isInteger(Number(config.brandIdx)) ? Number(config.brandIdx) : -1,
    idIdx: Number(config.idIdx),
    nameIdx: Number(config.nameIdx),
    stockIdx: Number(config.stockIdx),
    priceIdx: Number(config.priceIdx),
    brandFromName: config.brandFromName === true,
    ignoreArticleParens: config.ignoreArticleParens === true,
  };
}

async function loadBrandIndex() {
  const base = `/artifacts/${APP_ID}/public`;
  const [brandsSnap, synonymsSnap, masterSnap] = await Promise.all([
    db.collection(`${base}/meta/brands`).get(),
    db.collection(`${base}/data/brandSynonyms`).get(),
    db.collection(`${base}/data/productMasterData`).get(),
  ]);
  const entries = [];
  brandsSnap.forEach((docSnap) => {
    const name = String(docSnap.data()?.name || docSnap.id || "").trim();
    if (name) entries.push({ alias: name, canonical: name });
  });
  synonymsSnap.forEach((docSnap) => {
    const data = docSnap.data() || {};
    const canonical = String(data.canonical || "").trim();
    const old = String(data.old || "").trim();
    if (canonical) entries.push({ alias: canonical, canonical });
    if (old && canonical) entries.push({ alias: old, canonical });
  });
  masterSnap.forEach((docSnap) => {
    const brand = String(docSnap.data()?.brand || "").trim();
    if (brand) entries.push({ alias: brand, canonical: brand });
  });
  logger.info("supplier brand index", {
    brands: brandsSnap.size,
    synonyms: synonymsSnap.size,
    master: masterSnap.size,
  });
  return buildBrandIndex(entries);
}

async function withInbox(fn) {
  const user = String(MAIL_LOGIN.value() || "").trim();
  const pass = String(MAIL_PASS.value() || "").trim();
  if (!user || !pass) throw new Error("Пошту для прайсів ще не налаштовано.");
  const client = new ImapFlow({
    host: "imap.gmail.com",
    port: 993,
    secure: true,
    auth: { user, pass },
    logger: false,
  });
  await client.connect();
  try {
    await client.mailboxOpen("INBOX", { readOnly: true });
    return await fn(client);
  } finally {
    try { await client.logout(); } catch { /* з'єднання вже закрите */ }
  }
}

async function findLatestMessage(client, supplier) {
  const from = String(supplier.mailFrom || "").trim();
  if (!from) throw new Error("У постачальника не вказано адресу відправника.");
  const subjectNeedle = String(supplier.mailSubject || "").trim().toLowerCase();
  const query = subjectNeedle ? { from, subject: supplier.mailSubject.trim() } : { from };
  let uids = await client.search(query, { uid: true });
  if (subjectNeedle && !(uids || []).length) {
    uids = await client.search({ from }, { uid: true });
  }
  const ordered = (uids || []).sort((a, b) => b - a).slice(0, subjectNeedle ? 40 : 80);
  for (const uid of ordered) {
    const full = await client.fetchOne(String(uid), { source: true, envelope: true, uid: true }, { uid: true });
    if (!full?.source) continue;
    const parsed = await simpleParser(full.source);
    const subject = String(parsed.subject || full.envelope?.subject || "");
    if (subjectNeedle && !subject.toLowerCase().includes(subjectNeedle)) continue;
    const file = pickAttachment(parsed);
    if (!file) continue;
    const messageId = parsed.messageId || `uid-${uid}`;
    return { messageId, subject, filename: file.filename || "", file };
  }
  return null;
}

async function loadLatest(supplier) {
  return withInbox((client) => findLatestMessage(client, supplier));
}

async function importMessage(supplier, message, config) {
  const allRows = await rowsFromAttachment(message.file);
  if (!allRows) throw new Error("У листі немає файлу Excel (.xlsx) або CSV.");
  const brandIndex = config.brandFromName ? await loadBrandIndex() : [];
  const { products, skipped } = productsFromSheet(allRows, config, brandIndex);
  if (!products.length) throw new Error("У файлі немає рядків із брендом, артикулом, ціною і залишком.");
  const saved = await processAndSaveProducts(products, { id: supplier.id, name: supplier.name });
  await recordPriceImport({
    supplierId: supplier.id,
    supplierName: supplier.name,
    source: "email",
    status: "ok",
    loaded: saved.ok,
    unrecognized: skipped + (Number(saved.skipped) || 0),
    filteredOut: saved.filteredOut,
    removed: saved.removed,
    total: products.length + skipped,
  });
  await seenRef(message.messageId).set({
    messageId: message.messageId,
    supplierId: supplier.id,
    filename: message.filename,
    subject: message.subject,
    at: FieldValue.serverTimestamp(),
  });
  return { ...saved, skippedSheet: skipped, messageId: message.messageId, filename: message.filename };
}

async function runSupplierMail(supplierId, { mapping, messageId, onlyNew }) {
  const ref = db.doc(`/artifacts/${APP_ID}/public/data/suppliers/${supplierId}`);
  const snap = await ref.get();
  if (!snap.exists) throw new Error("Постачальника не знайдено.");
  const supplier = { id: snap.id, ...(snap.data() || {}) };
  const message = await loadLatest(supplier);
  if (!message) throw new Error("Лист із прайсом від цього відправника не знайдено.");
  if (messageId && message.messageId !== messageId) {
    throw new Error("У скриньці вже є новіший лист. Відкрийте зіставлення ще раз.");
  }

  const config = mapping || supplier.importConfig;
  if (!validConfig(config)) {
    const rows = (await rowsFromAttachment(message.file) || []).slice(0, PREVIEW_ROWS);
    const headers = (rows[0] || []).map((cell) => String(cell || "").trim());
    return {
      needsMapping: true,
      messageId: message.messageId,
      filename: message.filename,
      subject: message.subject,
      headers,
      rows,
    };
  }

  if (onlyNew) {
    const seen = await seenRef(message.messageId).get();
    if (seen.exists) return { imported: false, reason: "already", messageId: message.messageId };
  }

  if (mapping) {
    await ref.set({ importConfig: readImportConfig(mapping) }, { merge: true });
  }

  const result = await importMessage(supplier, message, readImportConfig(config));
  await ref.set({ lastUpdateTime: FieldValue.serverTimestamp() }, { merge: true });
  return { imported: true, ...result };
}

exports.importSupplierFromMail = onCall({
  region: REGION,
  cors: true,
  timeoutSeconds: 540,
  memory: "1GiB",
  secrets: [MAIL_LOGIN, MAIL_PASS],
}, async (request) => {
  isAdminReq(request);
  const supplierId = String(request.data?.supplierId || "").trim();
  if (!supplierId) throw new HttpsError("invalid-argument", "Вкажіть постачальника.");
  try {
    return await runSupplierMail(supplierId, {
      mapping: request.data?.mapping || null,
      messageId: request.data?.messageId || null,
      onlyNew: false,
    });
  } catch (error) {
    await recordPriceImport({
      supplierId,
      source: "email",
      status: "failed",
      error: error.message,
    });
    logger.error("importSupplierFromMail failed", { supplierId, message: error.message });
    throw new HttpsError("internal", error.message || "Не вдалося забрати прайс із пошти.");
  }
});

exports.supplierMailScheduler = onSchedule({
  region: REGION,
  schedule: "15 * * * 1-5",
  timeZone: "Europe/Kyiv",
  timeoutSeconds: 540,
  memory: "1GiB",
  maxInstances: 1,
  secrets: [MAIL_LOGIN, MAIL_PASS],
}, async () => {
  const snap = await db.collection(`/artifacts/${APP_ID}/public/data/suppliers`).get();
  for (const docSnap of snap.docs) {
    const data = docSnap.data() || {};
    if (data.updateMethod !== "email") continue;
    if (!data.mailFrom || !validConfig(data.importConfig)) continue;
    // Старі картки пошти збережені без розкладу і з autoUpdate=false. Для них діє типовий будній ранок.
    if (data.schedule && data.autoUpdate === false) continue;
    if (!mailScheduleDue(data.schedule, data.lastUpdateTime)) continue;
    try {
      const result = await runSupplierMail(docSnap.id, { onlyNew: true });
      logger.info("supplier mail", { supplier: data.name, result: result.imported ? "imported" : result.reason || "preview" });
    } catch (error) {
      const message = error.message || String(error);
      if (!message.includes("не знайдено")) {
        await recordPriceImport({
          supplierId: docSnap.id,
          supplierName: data.name,
          source: "email",
          status: "failed",
          error: message,
        });
      }
      logger.error("supplier mail failed", { supplier: data.name, message });
    }
  }
});
