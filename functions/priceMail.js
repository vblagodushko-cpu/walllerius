/**
 * Розсилка клієнтських прайсів Excel.
 * Отримувачі — клієнти з priceMail === true і заповненим email.
 * Період і годину задає адмін. Пароль пошти лише в секретах MAIL_LOGIN і MAIL_PASS.
 */
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { defineSecret } = require("firebase-functions/params");
const logger = require("firebase-functions/logger");
const nodemailer = require("nodemailer");
const { FieldValue } = require("firebase-admin/firestore");
const { db, APP_ID } = require("./shared");
const { rowsFromProducts, buildClientPriceWorkbook, kyivStamp, VALID_PRICE_TYPES } = require("./clientPriceSheet");

const REGION = process.env.FUNCTION_REGION || "europe-central2";
const MAIL_LOGIN = defineSecret("MAIL_LOGIN");
const MAIL_PASS = defineSecret("MAIL_PASS");
const SETTINGS_PATH = `/artifacts/${APP_ID}/private/data/priceMail/settings`;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isAdminReq(request) {
  return request.auth?.token?.admin === true;
}

function settingsRef() {
  return db.doc(SETTINGS_PATH);
}

function normalizeSettings(data) {
  const everyDays = Number(data?.everyDays);
  const hour = Number(data?.hour);
  return {
    enabled: data?.enabled === true,
    everyDays: Number.isInteger(everyDays) && everyDays >= 1 && everyDays <= 60 ? everyDays : 7,
    hour: Number.isInteger(hour) && hour >= 0 && hour <= 23 ? hour : 8,
    lastRunAt: Number(data?.lastRunAt) || null,
    lastResult: data?.lastResult || null,
    lockUntil: Number(data?.lockUntil) || 0,
  };
}

function kyivHour(now = new Date()) {
  return Number(new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/Kyiv",
    hour: "2-digit",
    hourCycle: "h23",
  }).format(now));
}

function isDue(settings, now = Date.now()) {
  if (!settings.enabled) return false;
  if (kyivHour(new Date(now)) !== settings.hour) return false;
  if (!settings.lastRunAt) return true;
  return now - settings.lastRunAt >= settings.everyDays * 24 * 60 * 60 * 1000;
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

async function loadWarehouseProducts() {
  const snapshot = await db.collection(`/artifacts/${APP_ID}/public/data/products`)
    .where("ukrSkladId", ">", "")
    .select("brand", "id", "name", "offers", "warehouseReserved")
    .get();
  return snapshot.docs.map((docSnap) => docSnap.data() || {});
}

function mailTransport() {
  const user = String(MAIL_LOGIN.value() || "").trim();
  const pass = String(MAIL_PASS.value() || "").trim();
  if (!user || !pass) throw new Error("Пошту для розсилки ще не налаштовано.");
  return nodemailer.createTransport({
    host: "smtp.gmail.com",
    port: 465,
    secure: true,
    auth: { user, pass },
  });
}

async function sendPriceMails() {
  const clientsSnap = await db.collection(`/artifacts/${APP_ID}/public/data/clients`)
    .where("priceMail", "==", true)
    .get();

  const rateSnap = await db.doc(`/artifacts/${APP_ID}/public/meta/currencyRates/uahToEur`).get();
  const rate = Number(rateSnap.exists ? rateSnap.data()?.rate : 0);
  if (!rate || rate <= 0) throw new Error("Курс гривні ще не налаштовано.");

  const products = await loadWarehouseProducts();
  const stamp = kyivStamp();
  const fromUser = String(MAIL_LOGIN.value() || "").trim();
  const transport = mailTransport();
  await transport.verify();

  const result = { sent: 0, skipped: 0, failed: 0, errors: [] };

  for (const clientSnap of clientsSnap.docs) {
    const client = clientSnap.data() || {};
    const email = String(client.email || "").trim();
    if (!EMAIL_RE.test(email)) {
      result.skipped += 1;
      continue;
    }

    try {
      const rulesSnap = await db.doc(`/artifacts/${APP_ID}/public/data/clientPricingRules/${clientSnap.id}`).get();
      const priceType = VALID_PRICE_TYPES.includes(client.priceType) ? client.priceType : "роздріб";
      const rows = rowsFromProducts(products, {
        priceType,
        rules: rulesSnap.exists ? normalizeClientRules(rulesSnap.data()) : null,
        rate,
      });
      const { buffer, fileName } = await buildClientPriceWorkbook(rows, { formedOn: stamp });
      await transport.sendMail({
        from: `"price" <${fromUser}>`,
        to: email,
        subject: `Прайс Olimp Auto ${stamp.label}`,
        text: [
          "Добрий день.",
          "",
          "У вкладенні актуальний прайс Olimp Auto.",
          `Файл сформовано ${stamp.label}. Позицій: ${rows.length}.`,
          "",
          "oil.olimp-auto.biz",
        ].join("\n"),
        attachments: [{
          filename: fileName,
          content: Buffer.from(buffer),
          contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        }],
      });
      result.sent += 1;
    } catch (error) {
      result.failed += 1;
      if (result.errors.length < 8) {
        result.errors.push(`${clientSnap.id}: ${error.message || "помилка"}`);
      }
      logger.error("price mail failed", { clientId: clientSnap.id, message: error.message });
    }
  }

  logger.info("price mail finished", { sent: result.sent, skipped: result.skipped, failed: result.failed });
  return result;
}

async function runMailing({ force }) {
  const ref = settingsRef();
  const snap = await ref.get();
  const settings = normalizeSettings(snap.exists ? snap.data() : {});
  const now = Date.now();

  if (!force && !isDue(settings, now)) {
    return { skipped: true, reason: "not-due" };
  }
  if (settings.lockUntil > now) {
    return { skipped: true, reason: "busy" };
  }

  await ref.set({ lockUntil: now + 20 * 60 * 1000 }, { merge: true });
  try {
    const result = await sendPriceMails();
    await ref.set({
      lastRunAt: Date.now(),
      lastResult: result,
      lockUntil: 0,
      updatedAt: FieldValue.serverTimestamp(),
    }, { merge: true });
    return { skipped: false, ...result };
  } catch (error) {
    await ref.set({ lockUntil: 0 }, { merge: true });
    throw error;
  }
}

exports.getPriceMailSettings = onCall({ region: REGION, cors: true }, async (request) => {
  if (!isAdminReq(request)) throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");
  const snap = await settingsRef().get();
  const settings = normalizeSettings(snap.exists ? snap.data() : {});
  return {
    enabled: settings.enabled,
    everyDays: settings.everyDays,
    hour: settings.hour,
    lastRunAt: settings.lastRunAt,
    lastResult: settings.lastResult,
  };
});

exports.savePriceMailSettings = onCall({ region: REGION, cors: true }, async (request) => {
  if (!isAdminReq(request)) throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");
  const everyDays = Number(request.data?.everyDays);
  const hour = Number(request.data?.hour);
  if (!Number.isInteger(everyDays) || everyDays < 1 || everyDays > 60) {
    throw new HttpsError("invalid-argument", "Період має бути від 1 до 60 днів.");
  }
  if (!Number.isInteger(hour) || hour < 0 || hour > 23) {
    throw new HttpsError("invalid-argument", "Година має бути від 0 до 23.");
  }
  await settingsRef().set({
    enabled: request.data?.enabled === true,
    everyDays,
    hour,
    updatedAt: FieldValue.serverTimestamp(),
  }, { merge: true });
  return { success: true };
});

exports.sendPriceMailNow = onCall({
  region: REGION,
  cors: true,
  timeoutSeconds: 540,
  memory: "1GiB",
  secrets: [MAIL_LOGIN, MAIL_PASS],
}, async (request) => {
  if (!isAdminReq(request)) throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");
  try {
    return await runMailing({ force: true });
  } catch (error) {
    logger.error("price mail now failed", { message: error.message });
    throw new HttpsError("internal", "Не вдалося надіслати прайси.");
  }
});

exports.priceMailScheduler = onSchedule({
  region: REGION,
  schedule: "5 * * * *",
  timeZone: "Europe/Kyiv",
  timeoutSeconds: 540,
  memory: "1GiB",
  secrets: [MAIL_LOGIN, MAIL_PASS],
}, async () => {
  try {
    const result = await runMailing({ force: false });
    logger.info("price mail scheduler", result);
  } catch (error) {
    logger.error("price mail scheduler failed", { message: error.message });
  }
});
