// Перевірка перенесень взаєморозрахунків між клієнтами.
// Ключ документа один на валюту. Якщо він лежить на двох клієнтах, лишаємо свіжіший запис.
const { onSchedule } = require("firebase-functions/v2/scheduler");
const logger = require("firebase-functions/logger");
const { FieldValue } = require("firebase-admin/firestore");
const { db, APP_ID } = require("./shared");

const REGION = process.env.FUNCTION_REGION || "europe-central2";
const CURRENCIES = ["EUR", "USD", "UAH"];

function updatedAtMs(value) {
  if (!value) return 0;
  if (typeof value.toMillis === "function") return value.toMillis();
  if (typeof value.seconds === "number") return value.seconds * 1000;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function ownerRef(currency, key) {
  return db.doc(`/artifacts/${APP_ID}/private/data/settlementOwners/${currency}_${key}`);
}

/** З кількох копій одного документа лишаємо найсвіжішу. */
function pickCurrentOwner(copies) {
  return [...copies].sort((a, b) => {
    const byTime = updatedAtMs(b.updatedAt) - updatedAtMs(a.updatedAt);
    if (byTime) return byTime;
    return String(a.clientId).localeCompare(String(b.clientId));
  })[0];
}

function sumLedgerBalance(rows) {
  const balance = rows.reduce((sum, row) => sum + Number(row.delta || 0), 0);
  return Math.round(balance * 100) / 100;
}

async function recomputeClientBalance(clientId, currency) {
  const base = db.collection(`/artifacts/${APP_ID}/public/data/settlements`).doc(clientId);
  const snap = await base.collection(`ledger-${currency}`).select("delta").get();
  const rows = snap.docs.map((doc) => doc.data() || {});
  const balance = sumLedgerBalance(rows);
  await base.collection("balances").doc(currency).set(
    {
      balance,
      count: snap.size,
      lastImportedAt: FieldValue.serverTimestamp(),
      sourceFile: "agent",
      clientCode: clientId,
      currency,
    },
    { merge: true }
  );
  return { balance, count: snap.size };
}

async function writeOwner(copy) {
  await ownerRef(copy.currency, copy.key).set(
    {
      clientId: copy.clientId,
      currency: copy.currency,
      key: copy.key,
      delta: Number(copy.delta || 0),
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true }
  );
}

async function reconcileSettlementOwners() {
  const clientRefs = await db.collection(`/artifacts/${APP_ID}/public/data/settlements`).listDocuments();
  const groups = new Map();
  let scanned = 0;

  for (const clientRef of clientRefs) {
    for (const currency of CURRENCIES) {
      const snap = await clientRef.collection(`ledger-${currency}`).select("delta", "updatedAt").get();
      snap.forEach((docSnap) => {
        scanned += 1;
        const groupKey = `${currency}_${docSnap.id}`;
        const list = groups.get(groupKey) || [];
        const data = docSnap.data() || {};
        list.push({
          clientId: clientRef.id,
          currency,
          key: docSnap.id,
          delta: Number(data.delta || 0),
          updatedAt: data.updatedAt || null,
        });
        groups.set(groupKey, list);
      });
    }
  }

  let owners = 0;
  let duplicates = 0;
  let removed = 0;
  const touched = new Set();

  for (const copies of groups.values()) {
    const winner = pickCurrentOwner(copies);
    await writeOwner(winner);
    owners += 1;
    if (copies.length < 2) continue;
    duplicates += 1;
    for (const copy of copies) {
      if (copy.clientId === winner.clientId) continue;
      await db
        .doc(`/artifacts/${APP_ID}/public/data/settlements/${copy.clientId}/ledger-${copy.currency}/${copy.key}`)
        .delete();
      touched.add(`${copy.clientId}|${copy.currency}`);
      removed += 1;
      logger.warn("settlements duplicate removed", {
        key: copy.key,
        currency: copy.currency,
        from: copy.clientId,
        kept: winner.clientId,
      });
    }
  }

  for (const item of touched) {
    const splitAt = item.indexOf("|");
    await recomputeClientBalance(item.slice(0, splitAt), item.slice(splitAt + 1));
  }

  const result = { clients: clientRefs.length, scanned, owners, duplicates, removed, recomputed: touched.size };
  await db.doc(`/artifacts/${APP_ID}/private/data/settlementTransferCheck/last`).set(
    { ...result, finishedAt: FieldValue.serverTimestamp() },
    { merge: true }
  );
  logger.info("settlementsTransferCheck", result);
  return result;
}

exports.settlementsTransferCheck = onSchedule(
  {
    schedule: "0 4 * * 0",
    timeZone: "Europe/Kyiv",
    region: REGION,
    timeoutSeconds: 540,
    memory: "1GiB",
  },
  async () => {
    await reconcileSettlementOwners();
  }
);

exports.reconcileSettlementOwners = reconcileSettlementOwners;
exports.recomputeClientBalance = recomputeClientBalance;
exports.pickCurrentOwner = pickCurrentOwner;
exports.sumLedgerBalance = sumLedgerBalance;
exports.updatedAtMs = updatedAtMs;
