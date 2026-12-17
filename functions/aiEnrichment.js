/**
 * AI-пропозиції для master-даних товару (Етап 1: текст, без автозбереження).
 */
const { onCall, HttpsError } = require("firebase-functions/v2/https");
const logger = require("firebase-functions/logger");
const { getFirestore } = require("firebase-admin/firestore");
const {
  APP_ID,
  normalizeArticle,
  normalizeBrandKey,
  getProductMasterData,
  str,
  normalizePack,
} = require("./shared");
const {
  parseToleranceTags,
  toleranceGroupsFromTags,
  tolerancePromptCatalog,
} = require("./shared/tolerances");
const {
  parseViscosityTags,
  viscosityGroupsFromTags,
} = require("./shared/viscosities");
const { matchAllowedCategories } = require("./categoryMatch");
const { filterKnownSynonyms } = require("./articleSynonyms");

const db = getFirestore();
const REGION = process.env.FUNCTION_REGION || "europe-central2";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";

function getGeminiApiKey() {
  return String(process.env.GEMINI_API_KEY || "").trim();
}
const MAX_DETAIL_BODY = 80000;
const RATE_LIMIT_MAX = 30;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;

const ALLOWED_FIELDS = new Set([
  "correctName",
  "categories",
  "pack",
  "tolerances",
  "viscosities",
  "synonyms",
  "detailBody",
]);

/** @type {Map<string, { count: number, resetAt: number }>} */
const rateLimitByUid = new Map();

/** @type {{ names: string[], expiresAt: number } | null} */
let categoryCache = null;

function checkRateLimit(uid) {
  const now = Date.now();
  let entry = rateLimitByUid.get(uid);
  if (!entry || now >= entry.resetAt) {
    entry = { count: 0, resetAt: now + RATE_LIMIT_WINDOW_MS };
    rateLimitByUid.set(uid, entry);
  }
  if (entry.count >= RATE_LIMIT_MAX) {
    throw new HttpsError(
      "resource-exhausted",
      "Ліміт AI-запитів вичерпано. Спробуйте пізніше."
    );
  }
  entry.count += 1;
}

async function loadCategoryNames() {
  const now = Date.now();
  if (categoryCache && now < categoryCache.expiresAt) {
    return categoryCache.names;
  }
  const snap = await db.collection(`/artifacts/${APP_ID}/public/meta/categories`).get();
  const names = [];
  const seen = new Set();
  snap.docs.forEach((docSnap) => {
    const data = docSnap.data() || {};
    const name = str(data.name || docSnap.id, 120).trim();
    if (!name) return;
    const key = name.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    names.push(name);
  });
  names.sort((a, b) => a.localeCompare(b, "uk"));
  categoryCache = { names, expiresAt: now + 60 * 60 * 1000 };
  return names;
}

function cleanList(value, maxItems = 80, maxLen = 120) {
  if (!Array.isArray(value)) return [];
  const seen = new Set();
  return value
    .map((item) => str(item, maxLen))
    .filter(Boolean)
    .filter((item) => {
      const key = item.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, maxItems);
}

function isFieldMissing(field, product, master) {
  if (field === "correctName") {
    return !str(master?.correctName || product?.name || "", 500).trim();
  }
  if (field === "categories") {
    const cats = Array.isArray(master?.categories)
      ? master.categories
      : (Array.isArray(product?.categories) ? product.categories : []);
    return cats.length === 0;
  }
  if (field === "pack") {
    return !str(master?.pack || product?.pack || "", 200).trim();
  }
  if (field === "tolerances") {
    return !str(master?.tolerances || product?.tolerances || "", 500).trim();
  }
  if (field === "viscosities") {
    return !str(master?.viscosities || product?.viscosities || "", 500).trim();
  }
  if (field === "synonyms") {
    const syns = Array.isArray(master?.synonyms)
      ? master.synonyms
      : (Array.isArray(product?.synonyms) ? product.synonyms : []);
    return syns.length === 0;
  }
  if (field === "detailBody") return true;
  return false;
}

function resolveTargetFields(requested, product, master, includeDetailBody, detailBodyExists) {
  const base = requested.length
    ? requested.filter((f) => ALLOWED_FIELDS.has(f))
    : ["correctName", "categories", "pack", "tolerances", "viscosities", "synonyms"];

  const fields = base.filter((field) => {
    if (field === "detailBody") {
      return includeDetailBody && !detailBodyExists;
    }
    return isFieldMissing(field, product, master);
  });

  if (includeDetailBody && !detailBodyExists && !fields.includes("detailBody")) {
    fields.push("detailBody");
  }

  return fields;
}

function parseGeminiJson(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) throw new Error("Порожня відповідь моделі.");
  try {
    return JSON.parse(trimmed);
  } catch {
    const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i);
    if (fence) return JSON.parse(fence[1].trim());
    throw new Error("Не вдалося розпарсити JSON від моделі.");
  }
}

const MAX_SOURCE_TEXT = 6000;
const MAX_SOURCE_URLS = 3;

/**
 * Завантажити текстовий вміст сторінки (server-side, без CORS).
 * Повертає рядок або null при помилці.
 */
async function fetchPageText(rawUrl) {
  let url;
  try {
    url = new URL(rawUrl);
  } catch {
    return null;
  }
  if (!["http:", "https:"].includes(url.protocol)) return null;

  try {
    const res = await fetch(url.href, {
      method: "GET",
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; ProductBot/1.0)",
        "Accept": "text/html,application/xhtml+xml,*/*",
        "Accept-Language": "uk,ru;q=0.8,en;q=0.6",
      },
      signal: AbortSignal.timeout(7000),
    });
    if (!res.ok) return null;
    const ct = res.headers.get("content-type") || "";
    if (!ct.includes("text/") && !ct.includes("application/xhtml")) return null;
    const html = await res.text();
    const text = html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<[^>]+>/g, " ")
      .replace(/&nbsp;/gi, " ")
      .replace(/&amp;/gi, "&")
      .replace(/&lt;/gi, "<")
      .replace(/&gt;/gi, ">")
      .replace(/&quot;/gi, '"')
      .replace(/&#\d+;/g, " ")
      .replace(/[ \t]{2,}/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    return text.slice(0, MAX_SOURCE_TEXT);
  } catch {
    return null;
  }
}

async function fetchSourceUrls(urls) {
  if (!Array.isArray(urls) || !urls.length) return [];
  const clean = urls
    .map((u) => str(u, 500).trim())
    .filter(Boolean)
    .slice(0, MAX_SOURCE_URLS);

  const results = await Promise.all(clean.map(async (u) => {
    const text = await fetchPageText(u);
    return text ? { url: u, text } : null;
  }));
  return results.filter(Boolean);
}

async function searchProductFacts(apiKey, { brand, id, name }) {
  const title = [brand, name, id].map((part) => str(part, 200)).filter(Boolean).join(" ");
  if (!title) return null;
  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}` +
    `:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{
        role: "user",
        parts: [{
          text:
            `Знайди в інтернеті опис автохімії «${title}». ` +
            "Перекажи лише факти зі знайдених сторінок: що це за продукт, колір, технологія або тип присадок, " +
            "для яких двигунів і систем, як застосовувати, офіційні допуски й об'єм. " +
            "Не вигадуй те, чого немає в джерелах. Якщо сторінок немає — так і напиши.",
        }],
      }],
      tools: [{ google_search: {} }],
    }),
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const errText = await res.text();
    logger.warn("Product web search failed", { status: res.status, body: errText.slice(0, 240) });
    return null;
  }
  const data = await res.json();
  const text = str(data?.candidates?.[0]?.content?.parts?.map((part) => part.text).filter(Boolean).join("\n"), 6000);
  const chunks = data?.candidates?.[0]?.groundingMetadata?.groundingChunks || [];
  const urls = [];
  chunks.forEach((chunk) => {
    const uri = str(chunk?.web?.uri, 500);
    if (uri && !urls.includes(uri)) urls.push(uri);
  });
  if (!text && !urls.length) return null;
  return { text, urls: urls.slice(0, MAX_SOURCE_URLS) };
}

async function callGemini(apiKey, systemPrompt, userPrompt) {
  const url =
    `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}` +
    `:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: "user", parts: [{ text: userPrompt }] }],
      generationConfig: {
        responseMimeType: "application/json",
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text();
    logger.warn("Gemini API error", { status: res.status, body: errText.slice(0, 300) });
    throw new HttpsError(
      "internal",
      "AI-сервіс тимчасово недоступний. Спробуйте пізніше."
    );
  }

  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!text) {
    throw new HttpsError("internal", "AI не повернув результат.");
  }
  return {
    parsed: parseGeminiJson(text),
    tokensUsed: Number(data?.usageMetadata?.totalTokenCount || 0),
  };
}

function sanitizeSuggestion(raw, targetFields, allowedCategories, context = {}) {
  const suggestion = {};
  const confidence = {};

  if (targetFields.includes("correctName")) {
    suggestion.correctName = str(raw.correctName, 500);
    confidence.correctName = clamp01(raw?.confidence?.correctName);
  }
  let categoryMatch = { picked: [], rejected: [] };
  if (targetFields.includes("categories")) {
    categoryMatch = matchAllowedCategories(raw.categories, allowedCategories, 3);
    suggestion.categories = categoryMatch.picked;
    confidence.categories = clamp01(raw?.confidence?.categories);
  }
  if (targetFields.includes("pack")) {
    suggestion.pack = normalizePack(raw.pack);
    confidence.pack = clamp01(raw?.confidence?.pack);
  }
  if (targetFields.includes("tolerances")) {
    suggestion.tolerances = str(raw.tolerances, 500);
    suggestion.toleranceTags = parseToleranceTags(suggestion.tolerances);
    suggestion.toleranceGroups = toleranceGroupsFromTags(suggestion.toleranceTags);
    confidence.tolerances = clamp01(raw?.confidence?.tolerances);
  }
  if (targetFields.includes("viscosities")) {
    suggestion.viscosities = str(raw.viscosities, 500);
    suggestion.viscosityTags = parseViscosityTags(suggestion.viscosities);
    suggestion.viscosityGroups = viscosityGroupsFromTags(suggestion.viscosityTags);
    confidence.viscosities = clamp01(raw?.confidence?.viscosities);
  }
  let synonymsRejected = [];
  if (targetFields.includes("synonyms")) {
    const filtered = filterKnownSynonyms(raw.synonyms, context.article, context.texts);
    suggestion.synonyms = filtered.kept;
    synonymsRejected = filtered.rejected;
    confidence.synonyms = filtered.kept.length ? clamp01(raw?.confidence?.synonyms) : null;
  }
  if (targetFields.includes("detailBody")) {
    suggestion.detailBody = str(raw.detailBody, MAX_DETAIL_BODY);
    confidence.detailBody = clamp01(raw?.confidence?.detailBody);
  }

  return {
    suggestion,
    confidence,
    notes: str(raw.notes, 1000),
    categoryMatch,
    synonymsRejected,
  };
}

function clamp01(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.max(0, Math.min(1, n));
}

function buildPrompt({
  brand,
  id,
  productName,
  master,
  targetFields,
  categoryNames,
  sourceDocs = [],
}) {
  const existing = {
    correctName: str(master?.correctName || "", 500),
    categories: Array.isArray(master?.categories) ? master.categories : [],
    pack: str(master?.pack || "", 200),
    tolerances: str(master?.tolerances || "", 500),
    viscosities: str(master?.viscosities || "", 500),
    synonyms: Array.isArray(master?.synonyms) ? master.synonyms : [],
  };

  const payload = {
    task: "fill_missing_product_fields",
    brand,
    id,
    currentName: productName,
    existingMaster: existing,
    fieldsToFill: targetFields,
    allowedCategories: categoryNames,
    allowedTolerances: tolerancePromptCatalog(),
    rules: [
      "Відповідь українською.",
      "Заповнюй лише fieldsToFill.",
      "categories — 1–3 назви з allowedCategories. Якщо товар це олива, рідина, фільтр, мастило чи автохімія, категорію обов'язково обери. Порожній categories лише коли жодна назва зі списку не підходить.",
      "synonyms — лише інше написання цього самого артикула, якщо воно дослівно є в currentName або в sourceDocuments. Якщо такого написання немає, поверни []. Не вигадуй кроси, OEM-номери, дефіси чи пробіли. Не записуй у synonyms в'язкість, допуски й об'єм.",
      "tolerances — лише коди з allowedTolerances, у форматі «СИСТЕМА КОД» (наприклад VW 504.00, ACEA C3, CHRYSLER ATF+4, VW G12+, NLGI 2, ASTM D3306, TOYOTA ATF-WS). Не вигадуй код, якого немає в списку, і не став допуск чужої групи.",
      "viscosities — в'язкість у форматі SAE (5W-30, 10W-40, 75W-90) або ISO VG (ISO VG 46, ISO VG 68). Лише реальні класи.",
      "pack — об'єм у літрах, лише число без одиниць: \"0.2\", \"1\", \"4\", \"5\", \"20\". Не пиши \"200 мл\", \"4л\", \"4 л\", \"1L\". 200 мл → \"0.2\". Для штучних товарів (фільтри, свічки) — порожній рядок.",
      "Якщо даних недостатньо для tolerances, viscosities, pack чи synonyms — порожній рядок або [] і поясни в notes. На categories це правило не поширюється.",
      "Не вигадуй OEM/стандарти без впевненості.",
      "detailBody — розгорнутий опис для картки товару, звичайний текст без markdown. Якщо у sourceDocuments або в полі tolerances картки є допуски — переліч їх. Якщо допусків немає, не згадуй їх узагалі: не пиши, що допуски відсутні, не знайдені чи не вказані в документації. Рекомендації із застосування пиши завжди: для яких двигунів, систем і умов продукт призначений, як застосовувати, інтервал заміни, якщо це сказано в джерелі. Бери конкретні факти зі sourceDocuments: колір, технологію, призначення. Допуск, якого немає ні в джерелі, ні в картці, ні в allowedTolerances, не пиши.",
      ...(sourceDocs.length ? ["sourceDocuments надані користувачем — використовуй їх як першоджерело."] : []),
    ],
    responseSchema: {
      correctName: "string",
      categories: ["string"],
      pack: "string (літри, число без одиниць)",
        tolerances: "string",
        viscosities: "string",
        synonyms: ["string"],
      detailBody: "string",
      notes: "string",
      confidence: {
        correctName: 0,
        categories: 0,
        pack: 0,
          tolerances: 0,
          viscosities: 0,
          synonyms: 0,
        detailBody: 0,
      },
    },
  };

  if (sourceDocs.length) {
    payload.sourceDocuments = sourceDocs.map((d, i) => ({
      index: i + 1,
      url: d.url,
      text: d.text,
    }));
  }

  return JSON.stringify(payload, null, 2);
}

function buildCategoryRetryPrompt({ brand, id, productName, categoryNames, previous }) {
  return JSON.stringify({
    task: "pick_categories_only",
    brand,
    id,
    currentName: productName,
    previousCategories: previous,
    allowedCategories: categoryNames,
    rules: [
      "Поверни лише JSON: { \"categories\": [\"точна назва з allowedCategories\"], \"notes\": \"\", \"confidence\": { \"categories\": 0.8 } }.",
      "1–3 категорії. Назву бери зі списку allowedCategories.",
      "Порожній масив лише якщо жодна категорія зі списку не описує товар.",
    ],
  });
}

const SYSTEM_PROMPT =
  "Ти каталогіст B2B автозапчастин та автохімії в Україні. " +
  "Повертай лише валідний JSON за responseSchema. Без markdown. " +
  "Синоніми артикула не вигадуй: якщо іншого написання немає у вхідних даних, synonyms має бути порожнім масивом. " +
  "Допуски бери тільки з allowedTolerances. Плюс у коді не викидай. " +
  "У детальному описі дай рекомендації із застосування. Допуски називай лише коли вони є. Якщо їх немає — пропустіть цю тему без пояснень.";

exports.suggestProductEnrichment = onCall(
  { region: REGION, cors: true, timeoutSeconds: 120 },
  async (request) => {
    if (!request.auth?.token?.admin) {
      throw new HttpsError("permission-denied", "Потрібен адмін-доступ.");
    }

    const apiKey = getGeminiApiKey();
    if (!apiKey) {
      throw new HttpsError(
        "failed-precondition",
        "GEMINI_API_KEY не налаштовано на сервері."
      );
    }

    checkRateLimit(request.auth.uid);

    const {
      productDocId,
      brand,
      id,
      missingFields,
      includeDetailBody = true,
      sourceUrls = [],
    } = request.data || {};

    const cleanProductDocId = str(productDocId, 200);
    const cleanBrand = str(brand, 120).replace(/\s{2,}/g, " ").trim();
    const cleanId = normalizeArticle(id);

    if (!cleanProductDocId || !cleanBrand || !cleanId) {
      throw new HttpsError("invalid-argument", "productDocId, brand та id обов'язкові.");
    }

    const productRef = db.doc(`/artifacts/${APP_ID}/public/data/products/${cleanProductDocId}`);
    const [productSnap, master, categoryNames] = await Promise.all([
      productRef.get(),
      getProductMasterData(cleanBrand, cleanId).catch(() => null),
      loadCategoryNames(),
    ]);

    if (!productSnap.exists) {
      throw new HttpsError("not-found", "Товар не знайдено.");
    }

    const product = productSnap.data() || {};
    const productBrand = str(product.brand, 120).replace(/\s{2,}/g, " ").trim();
    const productArticle = normalizeArticle(product.id);
    if (
      normalizeBrandKey(productBrand) !== normalizeBrandKey(cleanBrand) ||
      productArticle !== cleanId
    ) {
      throw new HttpsError("failed-precondition", "brand/id товару не збігаються.");
    }

    let detailBodyExists = false;
    if (includeDetailBody) {
      const detailSnap = await productRef.collection("details").doc("main").get();
      detailBodyExists = Boolean(str(detailSnap.data()?.body || "", 100).trim());
    }

    const requestedFields = Array.isArray(missingFields)
      ? missingFields.filter((f) => ALLOWED_FIELDS.has(f) || f === "detailBody")
      : [];

    const targetFields = resolveTargetFields(
      requestedFields,
      product,
      master,
      includeDetailBody,
      detailBodyExists
    );

    if (!targetFields.length) {
      return {
        success: true,
        suggestion: {},
        confidence: {},
        notes: "Усі обрані поля вже заповнені.",
        targetFields: [],
        model: GEMINI_MODEL,
        tokensUsed: 0,
      };
    }

    const rawSourceUrls = Array.isArray(sourceUrls) ? sourceUrls : [];
    const webFacts = targetFields.includes("detailBody")
      ? await searchProductFacts(apiKey, {
        brand: productBrand,
        id: cleanId,
        name: str(product.name, 500),
      }).catch((error) => {
        logger.warn("Product web search error", { message: String(error?.message || error) });
        return null;
      })
      : null;
    const sourceDocs = [
      ...(webFacts?.text ? [{ url: "web-search", text: webFacts.text }] : []),
      ...(await fetchSourceUrls([...(webFacts?.urls || []), ...rawSourceUrls])),
    ];
    if (rawSourceUrls.length) {
      logger.info("Source URLs fetched", {
        uid: request.auth.uid,
        requested: rawSourceUrls.length,
        fetched: sourceDocs.length,
      });
    }

    const userPrompt = buildPrompt({
      brand: productBrand,
      id: cleanId,
      productName: str(product.name, 500),
      master,
      targetFields,
      categoryNames,
      sourceDocs,
    });

    const { parsed, tokensUsed } = await callGemini(apiKey, SYSTEM_PROMPT, userPrompt);
    const sanitized = sanitizeSuggestion(parsed, targetFields, categoryNames, {
      article: cleanId,
      texts: [str(product.name, 500), ...sourceDocs.map((doc) => doc.text)],
    });
    let { suggestion, confidence, notes } = sanitized;
    if (
      targetFields.includes("synonyms")
      && !(suggestion.synonyms || []).length
      && sanitized.synonymsRejected.length
    ) {
      notes = [notes, "Синоніми не додано: іншого написання артикула у назві чи джерелі немає."].filter(Boolean).join(" ");
    }
    let categoryRejected = sanitized.categoryMatch.rejected;
    let categoryRetried = false;
    let tokensTotal = tokensUsed;

    const categoriesRequested = targetFields.includes("categories");
    if (categoriesRequested && !(suggestion.categories || []).length && categoryNames.length) {
      categoryRetried = true;
      try {
        const retry = await callGemini(
          apiKey,
          SYSTEM_PROMPT,
          buildCategoryRetryPrompt({
            brand: productBrand,
            id: cleanId,
            productName: str(product.name, 500),
            categoryNames,
            previous: parsed?.categories ?? null,
          })
        );
        tokensTotal += retry.tokensUsed;
        const rematch = matchAllowedCategories(retry.parsed?.categories, categoryNames, 3);
        categoryRejected = rematch.rejected;
        if (rematch.picked.length) {
          suggestion = { ...suggestion, categories: rematch.picked };
          confidence = {
            ...confidence,
            categories: clamp01(retry.parsed?.confidence?.categories),
          };
          const retryNotes = str(retry.parsed?.notes, 1000);
          notes = [notes, retryNotes].filter(Boolean).join(" ");
        }
      } catch (retryError) {
        logger.warn("Category retry failed", {
          productDocId: cleanProductDocId,
          message: String(retryError?.message || retryError).slice(0, 200),
        });
      }
    }

    const categoriesAssigned = (suggestion.categories || []).length;
    if (categoriesRequested && !categoriesAssigned) {
      logger.warn("Product category was not assigned", {
        uid: request.auth.uid,
        productDocId: cleanProductDocId,
        brand: productBrand,
        id: cleanId,
        raw: parsed?.categories ?? null,
        rejected: categoryRejected,
        retried: categoryRetried,
      });
    }

    logger.info("Product enrichment suggested", {
      uid: request.auth.uid,
      productDocId: cleanProductDocId,
      targetFields,
      sourceUrlsCount: sourceDocs.length,
      tokensUsed: tokensTotal,
      categoriesRequested,
      categoriesAssigned,
      categoriesRejected: categoryRejected,
      categoryRetried,
      synonymsAssigned: (suggestion.synonyms || []).length,
      synonymsRejected: sanitized.synonymsRejected,
    });

    return {
      success: true,
      suggestion,
      confidence,
      notes,
      targetFields,
      categoryMiss: categoriesRequested && !categoriesAssigned
        ? { rejected: categoryRejected, retried: categoryRetried }
        : null,
      model: GEMINI_MODEL,
      tokensUsed: tokensTotal,
    };
  }
);
