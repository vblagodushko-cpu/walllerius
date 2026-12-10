const test = require("node:test");
const assert = require("node:assert/strict");
const { buildCatalogIndex, cardArticles, stockFlags, FLAG_OWN, FLAG_PARTNER, FLAG_OWN_OFFER, FLAG_PARTNER_OFFER } = require("./catalogIndexBuild");

const normalizeArticle = (v) => String(v ?? "").trim().toUpperCase().replace(/\s+/g, "").replace(/[^\w.-]/g, "");
const normalizeBrandKey = (v) => String(v ?? "").replace(/[\s\u00A0]+/g, " ").trim().toLowerCase();
const norm = { normalizeArticle, normalizeBrandKey };

const cards = [
  { brand: "Fuchs", id: "601234", synonyms: ["600 999"], categories: ["Моторні\u00a0оливи"], pack: "5", viscosityTags: ["SAE:5W-30"], toleranceTags: ["VW:504.00", "vw:507.00"], correctName: "Titan GT1 5W-30 5L" },
  { brand: "FUCHS", id: "601235", categories: ["Моторні\u00a0оливи"], pack: "1", viscosityTags: ["SAE:5W-30"], toleranceTags: ["MB:229.51"], correctName: "Titan Supersyn 1L" },
  { brand: "Fuchs", id: "601236", categories: ["Трансмісійна олива"], pack: "20", viscosityTags: [], toleranceTags: ["ZF:TE-ML 14"], correctName: "Titan ATF 20L" },
  { brand: "Aral", id: "A1", categories: [], pack: "", viscosityTags: [], toleranceTags: [] },
];

test("тільки товари з майстер-карткою, параметри з картки", () => {
  const products = [
    { docId: "fuchs-601234", brand: "Fuchs", id: "601234", name: "x", offers: [{ supplier: "Мій склад", stock: 3 }] },
    { docId: "fuchs-600999", brand: "fuchs", id: "600999", name: "y", offers: [{ supplier: "Partner", stock: 2 }] },
    { docId: "fuchs-601235", brand: "FUCHS", id: "601235", offers: [] },
    { docId: "fuchs-601236", brand: "Fuchs", id: "601236", offers: [{ supplier: "Мій склад", stock: 1 }], warehouseReserved: 1 },
    { docId: "other-601234", brand: "Other", id: "601234", offers: [{ supplier: "Мій склад", stock: 9 }] },
  ];
  const index = buildCatalogIndex(cards, products, norm);
  assert.deepEqual(index.brands, ["Fuchs"]);
  assert.deepEqual(index.rows.map((row) => row[0]), ["fuchs-601236", "fuchs-601234", "fuchs-600999", "fuchs-601235"]);
  const byDoc = Object.fromEntries(index.rows.map((row) => [row[0], row]));
  const tagsOf = (ids) => ids.map((i) => index.tags[i]);
  assert.deepEqual(tagsOf(byDoc["fuchs-601234"][5]), ["VW:504.00", "VW:507.00"]);
  assert.deepEqual(tagsOf(byDoc["fuchs-601234"][4]), ["SAE:5W-30"]);
  assert.equal(index.categories[byDoc["fuchs-601234"][2][0]], "Моторні оливи");
  assert.equal(byDoc["fuchs-601234"][3], "5");
  assert.equal(byDoc["fuchs-601234"][6], FLAG_OWN | FLAG_OWN_OFFER);
  assert.equal(byDoc["fuchs-601234"][7], "titan gt1 5w-30 5l 601234 600 999", "назва, артикул і синоніми в одному рядку");
  assert.equal(byDoc["fuchs-601235"][7], "titan supersyn 1l 601235");
  assert.equal(byDoc["fuchs-600999"][6], FLAG_PARTNER | FLAG_PARTNER_OFFER);
  assert.equal(byDoc["fuchs-601235"][6], 0);
  assert.equal(byDoc["fuchs-601236"][6], FLAG_OWN_OFFER, "резерв з'їдає власний залишок");
});

test("варіанти категорій з різним регістром зводяться в одну", () => {
  const mixed = [
    { brand: "A", id: "1", categories: ["Фільтра"] },
    { brand: "A", id: "2", categories: ["фільтра"] },
    { brand: "A", id: "3", categories: ["Фільтра", " ФІЛЬТРА "] },
  ];
  const products = mixed.map((card) => ({ docId: `a-${card.id}`, brand: "A", id: card.id }));
  const index = buildCatalogIndex(mixed, products, norm);
  assert.deepEqual(index.categories, ["Фільтра"]);
  assert.deepEqual(index.rows.map((row) => row[2]), [[0], [0], [0]]);
});

test("артикули карток разом із синонімами, без дублів", () => {
  assert.deepEqual(cardArticles(cards, normalizeArticle), ["601234", "600999", "601235", "601236", "A1"]);
});

test("прапорці наявності", () => {
  assert.equal(stockFlags({ offers: [{ supplier: "Мій склад", stock: 5 }, { supplier: "P", stock: 1 }] }), FLAG_OWN | FLAG_PARTNER | FLAG_OWN_OFFER | FLAG_PARTNER_OFFER);
  assert.equal(stockFlags({ offers: [{ supplier: "P", stock: "0" }] }), FLAG_PARTNER_OFFER);
  assert.equal(stockFlags({}), 0);
});

test("документ влазить у ліміт Firestore на реальному обсязі", () => {
  const many = Array.from({ length: 1500 }, (_, i) => ({
    brand: `Brand ${i % 70}`, id: `ART${i}`, correctName: `Масло моторне Brand ${i % 70} Synthetic 5W-30 SN/CF ${i}L (шт.)`, categories: ["Моторні оливи"], pack: "4",
    viscosityTags: ["SAE:5W-30"], toleranceTags: ["VW:504.00", "MB:229.51", "BMW:LL-04"],
  }));
  const products = many.map((card, i) => ({ docId: `brand-${i}-art${i}-long-doc-id`, brand: card.brand, id: card.id, offers: [{ supplier: "Мій склад", stock: 1 }] }));
  const index = buildCatalogIndex(many, products, norm);
  assert.equal(index.rows.length, 1500);
  assert.ok(JSON.stringify(index.rows).length < 300_000);
});
