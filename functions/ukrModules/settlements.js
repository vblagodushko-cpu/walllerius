// functions/ukrModules/settlements.js
// Взаєморозрахунки з клієнтами з UkrSklad (заміна CSV на Google Drive + settlementsSyncIncremental).
// Агент шле по журналу (клієнт + валюта): змінені операції (upserts), видалені ключі (deletes),
// баланс і кількість (в останній частині), а для нового журналу ще allKeys (прибрати зайве зі старого синку).
// Схема Firestore та ключі операцій (YYYYMMDD-КОД-id) ті самі, що в settlements.js, тож портал не змінюється;
// додається поле balanceAfter (накопичене сальдо після операції).
const Joi = require("joi");
const logger = require("firebase-functions/logger");
const { FieldValue } = require("firebase-admin/firestore");
const { db, APP_ID } = require("../shared");

const KEY = Joi.string().pattern(/^\d{8}-[A-Z]{1,12}-\d{1,20}$/);
const money = Joi.number().min(-1e12).max(1e12).required();

const opSchema = Joi.object({
  key: KEY.required(),
  seq: Joi.number().integer().min(1).required(),
  date: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).required(),
  docNumber: Joi.string().max(60).allow("").default(""),
  docType: Joi.string().max(100).required(),
  docCode: Joi.string().valid("VNAKL", "PKAS", "VKAS", "VZNAKL", "PNAKL").required(),
  docId: Joi.string().pattern(/^\d{1,20}$/).required(),
  expense: money,
  income: money,
  delta: money,
  balanceAfter: money,
});

const ledgerItem = Joi.object({
  clientId: Joi.string().pattern(/^\d{1,12}$/).required(),
  currency: Joi.string().valid("EUR", "USD", "UAH").required(),
  upserts: Joi.array().items(opSchema).max(500).default([]),
  deletes: Joi.array().items(KEY).max(500).default([]),
  balance: Joi.number().min(-1e12).max(1e12),
  count: Joi.number().integer().min(0),
  allKeys: Joi.array().items(KEY).max(50000),
});

const payloadSchema = Joi.array().items(ledgerItem).max(500);

const BATCH = 400;
const CURRENCIES = ["EUR", "USD", "UAH"];

function noonUtc(isoDate) {
  const [y, m, d] = isoDate.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d, 12, 0, 0));
}

function ownerRef(currency, key) {
  return db.doc(`/artifacts/${APP_ID}/private/data/settlementOwners/${currency}_${key}`);
}

/** Після переносу оплати на іншого клієнта прибираємо її внесок зі старого сальдо. */
function balanceAfterRemovingPayment(balance, delta) {
  return Math.round((Number(balance || 0) - Number(delta || 0)) * 100) / 100;
}

async function commitOps(ops) {
  for (let i = 0; i < ops.length; i += BATCH) {
    const batch = db.batch();
    for (const fn of ops.slice(i, i + BATCH)) fn(batch);
    await batch.commit();
  }
}

async function applyLedger(it, totals) {
  const base = db.collection(`/artifacts/${APP_ID}/public/data/settlements`).doc(it.clientId);
  const ledgerCol = base.collection(`ledger-${it.currency}`);
  const balanceRef = base.collection("balances").doc(it.currency);
  const ops = [];

  // Новий журнал: старі документи, яких немає в агента (напр. непроведені), прибираємо
  if (Array.isArray(it.allKeys)) {
    const keep = new Set(it.allKeys);
    const existing = await ledgerCol.select().get();
    existing.forEach((d) => {
      if (!keep.has(d.id)) {
        ops.push((b) => b.delete(d.ref));
        totals.orphans += 1;
      }
    });
  }
  for (const k of it.deletes) {
    ops.push((b) => b.delete(ledgerCol.doc(k)));
    totals.deleted += 1;
  }
  for (const o of it.upserts) {
    ops.push((b) =>
      b.set(
        ledgerCol.doc(o.key),
        {
          seq: o.seq,
          date: noonUtc(o.date),
          docNumber: o.docNumber,
          docType: o.docType,
          docCode: o.docCode,
          docId: o.docId,
          expense: o.expense,
          income: o.income,
          delta: o.delta,
          balanceAfter: o.balanceAfter,
          currency: it.currency,
          clientCode: it.clientId,
          updatedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      )
    );
    totals.upserted += 1;
  }
  await commitOps(ops);

  if (it.balance !== undefined) {
    await balanceRef.set(
      {
        balance: it.balance,
        count: it.count ?? null,
        lastImportedAt: FieldValue.serverTimestamp(),
        sourceFile: "agent",
        clientCode: it.clientId,
        currency: it.currency,
      },
      { merge: true }
    );
    totals.balances += 1;
  }
}

async function dropMovedCopies(items, totals) {
  const winner = new Map();
  const balanceSent = new Set();
  for (const it of items) {
    if (it.balance !== undefined) balanceSent.add(`${it.clientId}|${it.currency}`);
    for (const op of it.upserts || []) winner.set(`${it.clientId}|${op.key}`, it.currency);
  }
  const ops = [];
  const balanceDelta = new Map();
  for (const [id, currency] of winner) {
    const splitAt = id.indexOf("|");
    const clientId = id.slice(0, splitAt);
    const key = id.slice(splitAt + 1);
    const base = db.collection(`/artifacts/${APP_ID}/public/data/settlements`).doc(clientId);
    for (const other of CURRENCIES) {
      if (other === currency) continue;
      const ref = base.collection(`ledger-${other}`).doc(key);
      const snap = await ref.get();
      if (!snap.exists) continue;
      const delta = Number(snap.data()?.delta || 0);
      ops.push((b) => b.delete(ref));
      const balKey = `${clientId}|${other}`;
      const acc = balanceDelta.get(balKey) || { delta: 0, count: 0 };
      acc.delta += delta;
      acc.count += 1;
      balanceDelta.set(balKey, acc);
      totals.moved += 1;
    }
  }
  await commitOps(ops);
  for (const [balKey, acc] of balanceDelta) {
    const splitAt = balKey.indexOf("|");
    const clientId = balKey.slice(0, splitAt);
    const currency = balKey.slice(splitAt + 1);
    const ref = db.collection(`/artifacts/${APP_ID}/public/data/settlements`).doc(clientId).collection("balances").doc(currency);
    const snap = await ref.get();
    if (!snap.exists || balanceSent.has(`${clientId}|${currency}`)) continue;
    const balance = Number(snap.data().balance || 0) - acc.delta;
    const count = Math.max(0, Number(snap.data().count || 0) - acc.count);
    await ref.set(
      { balance, count, lastImportedAt: FieldValue.serverTimestamp() },
      { merge: true }
    );
  }
}

async function apply(items) {
  const totals = { ledgers: items.length, upserted: 0, deleted: 0, orphans: 0, balances: 0, moved: 0 };
  const CONCURRENCY = 4;
  // Частини одного журналу мають іти по порядку - групуємо по ключу (клієнт|валюта)
  const byLedger = new Map();
  for (const it of items) {
    const k = `${it.clientId}|${it.currency}`;
    if (!byLedger.has(k)) byLedger.set(k, []);
    byLedger.get(k).push(it);
  }
  const groups = [...byLedger.values()];
  let failed = 0;
  for (let i = 0; i < groups.length; i += CONCURRENCY) {
    const part = groups.slice(i, i + CONCURRENCY);
    const settled = await Promise.allSettled(
      part.map(async (list) => {
        for (const it of list) await applyLedger(it, totals);
      })
    );
    settled.forEach((s, j) => {
      if (s.status === "rejected") {
        failed += 1;
        logger.error("settlements ledger failed", {
          clientId: part[j][0].clientId,
          currency: part[j][0].currency,
          error: String(s.reason?.message || s.reason),
        });
      }
    });
  }
  if (failed > 0) throw new Error(`settlements: ${failed} ledger(s) failed`);
  await dropMovedCopies(items, totals);
  await dropMovedClientCopies(items, totals);
  return totals;
}

async function dropMovedClientCopies(items, totals) {
  const balanceSent = new Set();
  const incoming = [];
  const deleted = [];
  for (const it of items) {
    if (it.balance !== undefined) balanceSent.add(`${it.clientId}|${it.currency}`);
    for (const op of it.upserts || []) {
      incoming.push({ clientId: it.clientId, currency: it.currency, key: op.key, delta: op.delta });
    }
    for (const key of it.deletes || []) {
      deleted.push({ clientId: it.clientId, currency: it.currency, key });
    }
  }

  for (const row of deleted) {
    const ref = ownerRef(row.currency, row.key);
    const snap = await ref.get();
    if (snap.exists && String(snap.data()?.clientId || "") === row.clientId) {
      await ref.delete();
    }
  }

  for (const row of incoming) {
    const ref = ownerRef(row.currency, row.key);
    const snap = await ref.get();
    const previous = snap.exists ? String(snap.data()?.clientId || "") : "";
    if (previous && previous !== row.clientId) {
      const oldBase = db.collection(`/artifacts/${APP_ID}/public/data/settlements`).doc(previous);
      const oldRef = oldBase.collection(`ledger-${row.currency}`).doc(row.key);
      const oldSnap = await oldRef.get();
      if (oldSnap.exists) {
        const delta = Number(oldSnap.data()?.delta || 0);
        await oldRef.delete();
        totals.moved += 1;
        const balKey = `${previous}|${row.currency}`;
        if (!balanceSent.has(balKey)) {
          const balRef = oldBase.collection("balances").doc(row.currency);
          const balSnap = await balRef.get();
          if (balSnap.exists) {
            const nextBalance = balanceAfterRemovingPayment(balSnap.data()?.balance, delta);
            const nextCount = Math.max(0, Number(balSnap.data()?.count || 0) - 1);
            await balRef.set(
              { balance: nextBalance, count: nextCount, lastImportedAt: FieldValue.serverTimestamp() },
              { merge: true }
            );
          }
        }
        logger.info("settlements moved payment", {
          key: row.key,
          currency: row.currency,
          from: previous,
          to: row.clientId,
        });
      }
    }
    await ref.set(
      { clientId: row.clientId, currency: row.currency, key: row.key, delta: row.delta },
      { merge: true }
    );
  }
}

module.exports = { name: "settlements", payloadSchema, apply, balanceAfterRemovingPayment };
