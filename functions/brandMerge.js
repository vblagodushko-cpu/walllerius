const { onCall, HttpsError } = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const { FieldValue } = require("firebase-admin/firestore");
const { db, APP_ID, normalizeArticle, clearMasterDataCache } = require("./shared");
const {
  normKey,
  brandCacheDocId,
  planBrandMove,
  remapPricingRules,
  remapBrandList,
} = require("./brandMergeCore");

const REGION = process.env.FUNCTION_REGION || "europe-central2";
const OPTIONS = { region: REGION, cors: true, timeoutSeconds: 540, memory: "512MiB" };

const base = `/artifacts/${APP_ID}`;
const products = () => db.collection(`${base}/public/data/products`);
const masterCards = () => db.collection(`${base}/public/data/productMasterData`);
const synonymsCol = () => db.collection(`${base}/public/data/brandSynonyms`);
const pricingRulesCol = () => db.collection(`${base}/public/data/pricingRules`);
const brandsCache = () => db.collection(`${base}/public/meta/brands`);
const foldersCol = () => db.collection(`${base}/public/meta/brandFolders`);
const mergeLogs = () => db.collection(`${base}/private/data/brandMergeLog`);

const MAX_OLDS = 50;
const LOG_CHUNK = 400;
const CONFLICT_SAMPLE = 50;

const requireAdmin = (request) => {
  if (request?.auth?.token?.admin !== true) {
    throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");
  }
};

const synonymDocId = (s) =>
  String(s ?? "").trim().toLowerCase().replace(/[\/.#$\[\]]/g, "-").replace(/\s+/g, "-").replace(/-+/g, "-").slice(0, 150);

function cleanBrandName(v) {
  return String(v ?? "").replace(/\s{2,}/g, " ").trim().slice(0, 120);
}

function parseMergeInput(data) {
  const canonical = cleanBrandName(data?.canonical);
  if (!canonical) throw new HttpsError("invalid-argument", "Вкажіть канонічну назву бренду.");
  const rawOlds = Array.isArray(data?.olds) ? data.olds : [];
  const seen = new Set();
  const olds = [];
  for (const item of rawOlds) {
    const name = String(item ?? "").trim();
    if (!name || name === canonical || seen.has(name)) continue;
    seen.add(name);
    olds.push(name);
  }
  if (!olds.length) throw new HttpsError("invalid-argument", "Оберіть хоча б один бренд для об'єднання.");
  if (olds.length > MAX_OLDS) throw new HttpsError("invalid-argument", `За раз можна об'єднати до ${MAX_OLDS} брендів.`);
  return { canonical, olds, dryRun: data?.dryRun === true };
}

async function itemsByBrand(collection, brand) {
  const snap = await collection.where("brand", "==", brand).select("id").get();
  return snap.docs.map((d) => ({ docId: d.id, id: String(d.get("id") ?? "") }));
}

function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

function groupMovesByBrand(moves) {
  const byBrand = new Map();
  for (const m of moves) {
    if (!byBrand.has(m.brand)) byBrand.set(m.brand, []);
    byBrand.get(m.brand).push(m.docId);
  }
  return byBrand;
}

/** Рахує все, що зміниться, не пишучи нічого. */
async function buildMergePlan({ canonical, olds }) {
  const oldKeys = new Set(olds.map(normKey));

  const canonicalProducts = await itemsByBrand(products(), canonical);
  const canonicalProductArticles = new Set(canonicalProducts.map((p) => normalizeArticle(p.id)).filter(Boolean));
  const oldProducts = [];
  for (const brand of olds) oldProducts.push({ brand, items: await itemsByBrand(products(), brand) });
  const productPlan = planBrandMove({ canonicalArticles: canonicalProductArticles, olds: oldProducts, normalizeArticle });

  const canonicalMaster = await itemsByBrand(masterCards(), canonical);
  const canonicalMasterArticles = new Set(canonicalMaster.map((p) => normalizeArticle(p.id)).filter(Boolean));
  const oldMaster = [];
  for (const brand of olds) oldMaster.push({ brand, items: await itemsByBrand(masterCards(), brand) });
  const masterPlan = planBrandMove({ canonicalArticles: canonicalMasterArticles, olds: oldMaster, normalizeArticle });

  const pricingSnap = await pricingRulesCol().get();
  const pricingChanges = [];
  let pricingMoved = 0;
  let pricingDropped = 0;
  pricingSnap.docs.forEach((d) => {
    const rules = d.get("rules");
    const res = remapPricingRules(rules, oldKeys, canonical);
    if (res.moved || res.dropped) {
      pricingChanges.push({ ref: d.ref, before: rules, after: res.rules });
      pricingMoved += res.moved;
      pricingDropped += res.dropped;
    }
  });

  const foldersSnap = await foldersCol().get();
  const folderChanges = [];
  foldersSnap.docs.forEach((d) => {
    const before = d.get("brands");
    if (!Array.isArray(before)) return;
    const res = remapBrandList(before, oldKeys, canonical);
    if (res.changed) folderChanges.push({ ref: d.ref, before, after: res.list });
  });

  const synonymsSnap = await synonymsCol().get();
  const canonicalKey = normKey(canonical);
  const clash = synonymsSnap.docs.find((d) => normKey(d.get("old")) === canonicalKey && normKey(d.get("canonical")) !== canonicalKey);
  if (clash) {
    throw new HttpsError(
      "failed-precondition",
      `«${canonical}» уже є синонімом бренду «${clash.get("canonical")}». Оберіть його канонічною назвою або спершу видаліть цей синонім.`
    );
  }
  const synonymRepoints = synonymsSnap.docs.filter((d) => {
    const target = String(d.get("canonical") ?? "");
    return oldKeys.has(normKey(target)) && target !== canonical;
  });

  const perBrand = olds.map((brand) => {
    const total = oldProducts.find((g) => g.brand === brand).items.length;
    const conflicts = productPlan.conflicts.filter((c) => c.brand === brand).length;
    return { brand, products: total, moved: total - conflicts, conflicts };
  });

  return {
    canonicalProducts,
    productPlan,
    masterPlan,
    pricingChanges,
    pricingMoved,
    pricingDropped,
    folderChanges,
    synonymRepoints,
    perBrand,
  };
}

function summarize(plan) {
  return {
    perBrand: plan.perBrand,
    productsToMove: plan.productPlan.moves.length,
    productConflicts: plan.productPlan.conflicts.length,
    productConflictSample: plan.productPlan.conflicts.slice(0, CONFLICT_SAMPLE),
    masterToMove: plan.masterPlan.moves.length,
    masterConflicts: plan.masterPlan.conflicts.length,
    pricingDocs: plan.pricingChanges.length,
    pricingMoved: plan.pricingMoved,
    pricingDropped: plan.pricingDropped,
    foldersTouched: plan.folderChanges.length,
    synonymsRepointed: plan.synonymRepoints.length,
  };
}

async function writeLogItems(logRef, items) {
  let n = 0;
  for (const part of chunk(items, 200)) {
    const batch = db.batch();
    for (const item of part) batch.set(logRef.collection("items").doc(String(n++).padStart(5, "0")), item);
    await batch.commit();
  }
}

async function applyMerge({ canonical, olds, plan, uid }) {
  const logRef = mergeLogs().doc();
  const items = [];

  const movedByBrand = groupMovesByBrand(plan.productPlan.moves);
  for (const [brand, ids] of movedByBrand.entries()) {
    for (const part of chunk(ids, LOG_CHUNK)) items.push({ kind: "products", brand, ids: part });
  }
  for (const [brand, ids] of groupMovesByBrand(plan.masterPlan.moves).entries()) {
    for (const part of chunk(ids, LOG_CHUNK)) items.push({ kind: "master", brand, ids: part });
  }
  for (const c of plan.pricingChanges) items.push({ kind: "doc", path: c.ref.path, before: { rules: c.before ?? [] } });
  for (const c of plan.folderChanges) items.push({ kind: "doc", path: c.ref.path, before: { brands: c.before } });
  for (const d of plan.synonymRepoints) items.push({ kind: "doc", path: d.ref.path, before: { canonical: d.get("canonical") } });

  const synonymDocs = [];
  for (const old of olds) {
    const ref = synonymsCol().doc(synonymDocId(old));
    const existing = await ref.get();
    synonymDocs.push({ ref, existed: existing.exists, before: existing.exists ? existing.data() : null, old });
    items.push({ kind: "synonym", path: ref.path, before: existing.exists ? existing.data() : null });
  }

  const cacheKeys = new Set([brandCacheDocId(canonical), ...olds.map(brandCacheDocId)]);
  const cacheBefore = new Map();
  for (const id of cacheKeys) {
    const snap = await brandsCache().doc(id).get();
    cacheBefore.set(id, snap.exists ? snap.data() : null);
    items.push({ kind: "cache", path: brandsCache().doc(id).path, before: snap.exists ? snap.data() : null });
  }

  await logRef.set({
    kind: "brandMerge",
    status: "applying",
    canonical,
    olds,
    createdAt: FieldValue.serverTimestamp(),
    createdBy: uid || null,
    summary: summarize(plan),
  });
  await writeLogItems(logRef, items);

  const writer = db.bulkWriter();
  let failed = 0;
  writer.onWriteError((err) => {
    failed++;
    logger.error("mergeBrands write failed", { path: err.documentRef?.path, error: err.message });
    return false;
  });

  for (const m of plan.productPlan.moves) writer.update(products().doc(m.docId), { brand: canonical });
  for (const m of plan.masterPlan.moves) writer.update(masterCards().doc(m.docId), { brand: canonical });

  for (const syn of synonymDocs) {
    writer.set(syn.ref, { old: syn.old, canonical, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
  }
  for (const d of plan.synonymRepoints) writer.update(d.ref, { canonical, updatedAt: FieldValue.serverTimestamp() });
  for (const c of plan.pricingChanges) writer.update(c.ref, { rules: c.after });
  for (const c of plan.folderChanges) writer.update(c.ref, { brands: c.after });

  const remaining = new Map();
  for (const brand of olds) remaining.set(brand, plan.productPlan.conflicts.filter((c) => c.brand === brand).length);
  const movedByOld = new Map(plan.perBrand.map((p) => [p.brand, p.moved]));
  const totalMoved = plan.productPlan.moves.length;

  const rows = new Map();
  for (const id of cacheKeys) {
    const before = cacheBefore.get(id);
    rows.set(id, before ? { ...before, variants: [...(before.variants || [])] } : null);
  }
  const canonicalId = brandCacheDocId(canonical);
  const canonicalRow = rows.get(canonicalId) || {
    name: canonical,
    canonical,
    variants: [],
    productCount: plan.canonicalProducts.length,
  };
  canonicalRow.name = canonical;
  canonicalRow.canonical = canonical;
  if (!canonicalRow.variants.includes(canonical)) canonicalRow.variants.push(canonical);
  if (typeof canonicalRow.productCount === "number") canonicalRow.productCount += totalMoved;
  rows.set(canonicalId, canonicalRow);

  for (const brand of olds) {
    const id = brandCacheDocId(brand);
    const row = rows.get(id);
    if (!row) continue;
    const left = remaining.get(brand) || 0;
    if (id === canonicalId) {
      if (left === 0) row.variants = row.variants.filter((v) => v !== brand);
      continue;
    }
    if (left === 0) {
      row.variants = row.variants.filter((v) => v !== brand);
    }
    if (row.variants.length && !row.variants.includes(row.name)) {
      row.name = row.variants[0];
      row.canonical = row.variants[0];
    }
    if (typeof row.productCount === "number") row.productCount = Math.max(0, row.productCount - (movedByOld.get(brand) || 0));
  }

  for (const [id, row] of rows.entries()) {
    const ref = brandsCache().doc(id);
    if (!row || (id !== canonicalId && row.variants.length === 0)) {
      writer.delete(ref);
      continue;
    }
    row.variants = [...new Set(row.variants)].sort();
    writer.set(ref, { ...row, updatedAt: FieldValue.serverTimestamp() });
  }

  await writer.close();
  clearMasterDataCache();
  await logRef.update({ status: failed ? "partial" : "done", failedWrites: failed, finishedAt: FieldValue.serverTimestamp() });
  return { logId: logRef.id, failedWrites: failed };
}

exports.mergeBrands = onCall(OPTIONS, async (request) => {
  requireAdmin(request);
  const input = parseMergeInput(request.data);
  const plan = await buildMergePlan(input);
  const summary = summarize(plan);
  if (input.dryRun) return { ok: true, dryRun: true, canonical: input.canonical, ...summary };

  const result = await applyMerge({ ...input, plan, uid: request.auth?.uid });
  logger.info("mergeBrands done", { canonical: input.canonical, olds: input.olds, ...result, moved: summary.productsToMove });
  return { ok: true, dryRun: false, canonical: input.canonical, ...summary, ...result };
});

exports.undoBrandMerge = onCall(OPTIONS, async (request) => {
  requireAdmin(request);
  const logId = String(request.data?.logId || "").trim();
  if (!logId) throw new HttpsError("invalid-argument", "Немає ідентифікатора об'єднання.");

  const logRef = mergeLogs().doc(logId);
  const logSnap = await logRef.get();
  if (!logSnap.exists || logSnap.get("kind") !== "brandMerge") throw new HttpsError("not-found", "Запис не знайдено.");
  if (logSnap.get("status") === "undone") throw new HttpsError("failed-precondition", "Це об'єднання вже скасовано.");

  const itemsSnap = await logRef.collection("items").get();
  const writer = db.bulkWriter();
  let failed = 0;
  writer.onWriteError((err) => {
    failed++;
    logger.error("undoBrandMerge write failed", { path: err.documentRef?.path, error: err.message });
    return false;
  });

  let restored = 0;
  for (const itemDoc of itemsSnap.docs) {
    const item = itemDoc.data();
    if (item.kind === "products" || item.kind === "master") {
      const col = item.kind === "products" ? products() : masterCards();
      for (const id of item.ids || []) {
        writer.update(col.doc(id), { brand: item.brand });
        restored++;
      }
    } else if (item.kind === "doc") {
      writer.update(db.doc(item.path), item.before || {});
    } else if (item.kind === "synonym" || item.kind === "cache") {
      const ref = db.doc(item.path);
      if (item.before) writer.set(ref, item.before);
      else writer.delete(ref);
    }
  }
  await writer.close();
  clearMasterDataCache();
  await logRef.update({ status: "undone", undoneAt: FieldValue.serverTimestamp(), undoFailedWrites: failed });
  return { ok: true, restored, failedWrites: failed };
});

exports.removeBrandSynonyms = onCall(OPTIONS, async (request) => {
  requireAdmin(request);
  const olds = (Array.isArray(request.data?.olds) ? request.data.olds : []).map(normKey).filter(Boolean);
  if (!olds.length) throw new HttpsError("invalid-argument", "Оберіть синоніми для видалення.");
  const keys = new Set(olds);

  const snap = await synonymsCol().get();
  const writer = db.bulkWriter();
  let deleted = 0;
  snap.docs.forEach((d) => {
    if (keys.has(normKey(d.get("old")))) {
      writer.delete(d.ref);
      deleted++;
    }
  });
  await writer.close();
  clearMasterDataCache();
  return { ok: true, deleted };
});

/** Прибирає з кешу брендів записи, які є синонімами іншого бренду, що вже є в кеші. Товарів не читає. */
exports.pruneBrandSynonymsFromCache = onCall(OPTIONS, async (request) => {
  requireAdmin(request);
  const [synSnap, cacheSnap] = await Promise.all([synonymsCol().get(), brandsCache().get()]);
  const cacheIds = new Set(cacheSnap.docs.map((d) => d.id));

  const toDelete = new Set();
  synSnap.docs.forEach((d) => {
    const oldId = brandCacheDocId(d.get("old"));
    const canonicalId = brandCacheDocId(d.get("canonical"));
    if (!oldId || oldId === canonicalId) return;
    if (cacheIds.has(oldId) && cacheIds.has(canonicalId)) toDelete.add(oldId);
  });

  const writer = db.bulkWriter();
  const names = [];
  cacheSnap.docs.forEach((d) => {
    if (toDelete.has(d.id)) {
      names.push(d.get("name") || d.id);
      writer.delete(d.ref);
    }
  });
  await writer.close();
  return { ok: true, deleted: names.length, names: names.slice(0, 100) };
});
