import { toleranceTagsForQuery } from "./tolerances.js";

export function compactArticle(value) {
  return String(value ?? "")
    .trim()
    .slice(0, 200)
    .toUpperCase()
    .replace(/\s+/g, "")
    .replace(/[^\w.-]/g, "")
    .replace(/[.-]/g, "");
}

export function productHaystack(product) {
  return [
    product?.name,
    product?.id,
    product?.brand,
    product?.pack,
    product?.viscosities,
    product?.tolerances,
    ...(Array.isArray(product?.viscosityTags) ? product.viscosityTags : []),
    ...(Array.isArray(product?.toleranceTags) ? product.toleranceTags : []),
    ...(Array.isArray(product?.synonyms) ? product.synonyms : []),
  ].filter(Boolean).join(" ").toLowerCase();
}

export function productMatchesListQuery(product, query) {
  const q = String(query || "").trim().toLowerCase();
  if (!q) return true;
  const haystack = productHaystack(product);
  if (haystack.includes(q)) return true;
  const tags = toleranceTagsForQuery(q);
  if (tags.length) {
    const have = new Set((Array.isArray(product?.toleranceTags) ? product.toleranceTags : []).map((tag) => String(tag).toUpperCase()));
    const tokens = q.split(/\s+/).filter(Boolean);
    const rest = tokens.filter((token) => !toleranceTagsForQuery(token).length);
    if (tags.some((tag) => have.has(tag)) && rest.every((token) => haystack.includes(token))) return true;
  }
  const needle = compactArticle(query);
  if (needle.length < 4) return false;
  const codes = [product?.id, ...(Array.isArray(product?.synonyms) ? product.synonyms : [])];
  return codes.some((code) => compactArticle(code) === needle);
}
