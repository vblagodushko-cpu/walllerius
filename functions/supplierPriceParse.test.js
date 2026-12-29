const test = require("node:test");
const assert = require("node:assert/strict");
const {
  normalizeArticleId,
  buildBrandIndex,
  brandFromProductName,
} = require("./supplierPriceParse");

const index = buildBrandIndex([
  { alias: "ELF", canonical: "ELF" },
  { alias: "Castrol", canonical: "Castrol" },
  { alias: "LIQUI MOLY", canonical: "LIQUI MOLY" },
  { alias: "Liqui Moly", canonical: "LIQUI MOLY" },
  { alias: "FEBI", canonical: "FEBI BILSTEIN" },
]);

test("дужки в артикулі можна відкинути", () => {
  assert.equal(normalizeArticleId("213935 (216689)", true), "213935");
  assert.equal(normalizeArticleId("213913 (217556)", true), "213913");
  assert.equal(normalizeArticleId("213935 (216689)", false), "213935216689");
});

test("бренд з назви бере найдовший відомий збіг", () => {
  assert.equal(brandFromProductName("Castrol Edge 5W30 LL 1л", index), "Castrol");
  assert.equal(brandFromProductName("LIQUI MOLY Top Tec 4200 5W-30", index), "LIQUI MOLY");
  assert.equal(brandFromProductName("ELF EVOLUTION 900 NF 5W40 4L", index), "ELF");
  assert.equal(brandFromProductName("FEBI ATF 1L", index), "FEBI BILSTEIN");
});

test("невідомий бренд бере перше слово назви", () => {
  assert.equal(brandFromProductName("Aral High Tronic 5W-40 1L", index), "Aral");
});

test("короткий бренд не чіпляється до довшого слова", () => {
  assert.equal(brandFromProductName("ELFMATIC G3 1L", index), "ELFMATIC");
});
