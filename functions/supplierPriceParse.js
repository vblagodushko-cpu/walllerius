/** Розбір бренду і артикула з прайсу постачальника. */

function cleanText(value) {
  return String(value ?? "").replace(/[\s\u00A0]+/g, " ").trim();
}

function brandKey(value) {
  return cleanText(value).toLowerCase();
}

function stripArticleParens(value) {
  return cleanText(String(value ?? "").replace(/\([^)]*\)/g, " ").replace(/（[^）]*）/g, " "));
}

function normalizeArticleId(value, ignoreParens) {
  const raw = ignoreParens ? stripArticleParens(value) : String(value ?? "");
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function brandBoundaryOk(nameLower, aliasLength) {
  if (aliasLength >= nameLower.length) return true;
  return /[\s\-_/.,;:]/.test(nameLower.charAt(aliasLength));
}

function buildBrandIndex(entries) {
  const byAlias = new Map();
  for (const entry of entries || []) {
    const alias = cleanText(entry?.alias);
    const canonical = cleanText(entry?.canonical || entry?.alias);
    const key = brandKey(alias);
    if (!key || !canonical) continue;
    const prev = byAlias.get(key);
    if (!prev || canonical.length >= prev.canonical.length) {
      byAlias.set(key, { alias, canonical, key });
    }
  }
  return [...byAlias.values()].sort((a, b) => b.key.length - a.key.length);
}

function brandFromProductName(name, brandIndex) {
  const raw = cleanText(name);
  if (!raw) return "";
  const lower = raw.toLowerCase();
  for (const item of brandIndex || []) {
    if (!lower.startsWith(item.key)) continue;
    if (!brandBoundaryOk(lower, item.key.length)) continue;
    return item.canonical;
  }
  return raw.split(" ")[0] || "";
}

function resolveImportBrand({ brandFromName, brandCell, name, brandIndex }) {
  if (brandFromName) return brandFromProductName(name, brandIndex);
  return cleanText(brandCell);
}

module.exports = {
  stripArticleParens,
  normalizeArticleId,
  buildBrandIndex,
  brandFromProductName,
  resolveImportBrand,
};
