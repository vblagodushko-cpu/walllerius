import test from "node:test";
import assert from "node:assert/strict";
import {
  decodeCatalogIndex, searchStockIndex, stockSearchChips, stockSearchCount,
  FLAG_OWN, FLAG_PARTNER, FLAG_OWN_OFFER, FLAG_PARTNER_OFFER,
} from "./catalogSearch.js";

const OWN = FLAG_OWN | FLAG_OWN_OFFER;
const PARTNER = FLAG_PARTNER | FLAG_PARTNER_OFFER;
const ALL = { withPartners: true };

const raw = {
  version: 1,
  brands: ["Castrol", "Fuchs", "Mobil"],
  categories: ["Моторні оливи", "Трансмісійна олива"],
  tags: ["SAE:5W-30", "SAE:5W-40", "VW:504.00", "VW:507.00", "MB:229.51", "SAE:75W-90"],
  rows: JSON.stringify([
    ["c1", 0, [0], "1", [0], [2, 3, 4], OWN],
    ["c4", 0, [0], "4", [0], [2, 3], PARTNER],
    ["f5", 1, [0], "5", [1], [4], OWN | PARTNER],
    ["f1", 1, [0], "1", [0], [2], FLAG_OWN_OFFER],
    ["m1", 2, [1], "1", [5], [], OWN],
  ]),
  builtAt: 1,
};

const index = decodeCatalogIndex(raw);
const count = (list, key, value) => list.find((item) => item[key] === value)?.count;

test("документ іншої версії або зіпсований не читається", () => {
  assert.equal(decodeCatalogIndex({ ...raw, version: 2 }), null);
  assert.equal(decodeCatalogIndex({ ...raw, rows: "{" }), null);
  assert.equal(decodeCatalogIndex(null), null);
});

test("без вибору — увесь індекс у порядку документа", () => {
  const result = searchStockIndex(index, {}, ALL);
  assert.deepEqual(result.docIds, ["c1", "c4", "f5", "f1", "m1"]);
  assert.equal(count(result.brands, "name", "Fuchs"), 2);
  assert.equal(count(result.categories, "name", "Моторні оливи"), 4);
});

test("бренди — АБО, лічильник бренду не залежить від вибору брендів", () => {
  const result = searchStockIndex(index, { brands: ["Castrol", "Mobil"] }, ALL);
  assert.deepEqual(result.docIds, ["c1", "c4", "m1"]);
  assert.equal(count(result.brands, "name", "Fuchs"), 2);
  assert.equal(result.brands.find((b) => b.name === "Castrol").active, true);
});

test("блоки між собою — І, лічильник категорії враховує бренд", () => {
  const result = searchStockIndex(index, { category: "Моторні оливи", brands: ["Castrol"] }, ALL);
  assert.deepEqual(result.docIds, ["c1", "c4"]);
  assert.equal(count(result.categories, "name", "Трансмісійна олива"), 0, "нуль показуємо, а не ховаємо");
  assert.equal(count(result.brands, "name", "Mobil"), 0);
});

test("в’язкість і фасовка — АБО всередині блоку", () => {
  const result = searchStockIndex(index, { viscosity: ["SAE:5W-30", "SAE:5W-40"], packs: ["approx-1"] }, ALL);
  assert.deepEqual(result.docIds, ["c1", "f1"]);
  assert.equal(count(result.packs, "id", "approx-5"), 1);
  assert.equal(count(result.viscosity, "tag", "SAE:75W-90"), 1, "своя в’язкість не звужує свій лічильник");
  assert.equal(count(result.viscosity, "tag", "SAE:5W-40"), 0, "5W-40 лише у 5 л, а вибрано ~1");
  assert.deepEqual(result.viscosity.map((item) => item.label), ["5W-30", "5W-40", "75W-90"]);
});

test("допуски — І: обидва мають бути на товарі", () => {
  const one = searchStockIndex(index, { tolerances: ["VW:504.00"] }, ALL);
  assert.deepEqual(one.docIds.sort(), ["c1", "c4", "f1"]);
  const both = searchStockIndex(index, { tolerances: ["VW:504.00", "MB:229.51"] }, ALL);
  assert.deepEqual(both.docIds, ["c1"]);
  const mb = both.tolerances.find((group) => group.system === "MB");
  assert.ok(mb, "система MB є серед фасетів");
  assert.equal(mb.choices.find((choice) => choice.tag === "MB:229.51").active, true);
});

test("видимість як у каталозі: без «Партнери» — лише Мій склад, «Наявні» — лише залишок", () => {
  assert.deepEqual(searchStockIndex(index, {}).docIds, ["c1", "f5", "f1", "m1"]);
  assert.deepEqual(searchStockIndex(index, {}, { inStockOnly: true }).docIds, ["c1", "f5", "m1"]);
  assert.deepEqual(searchStockIndex(index, {}, { inStockOnly: true, withPartners: true }).docIds, ["c1", "c4", "f5", "m1"]);
  assert.equal(count(searchStockIndex(index, {}).brands, "name", "Castrol"), 1);
});

test("чипи вибору знімаються по одному", () => {
  const sel = { category: "Моторні оливи", brands: ["Fuchs"], packs: ["approx-5"], tolerances: ["MB:229.51"] };
  const chips = stockSearchChips(sel);
  assert.deepEqual(chips.map((chip) => chip.label), ["Моторні оливи", "Fuchs", "~5 л", "MB 229.51"]);
  assert.deepEqual(chips[1].patch, { brands: [] });
  assert.equal(stockSearchCount(sel), 4);
});

const withText = decodeCatalogIndex({
  ...raw,
  rows: JSON.stringify([
    ["c1", 0, [0], "1", [0], [2, 3, 4], OWN, "magnatec 5w-30 a3/b4 1l 15f9f7"],
    ["c4", 0, [0], "4", [0], [2, 3], PARTNER, "edge 5w-30 ll 4l p999-g12"],
    ["f5", 1, [0], "5", [1], [4], OWN | PARTNER, "titan gt1 5w-40 5l 601234"],
    ["f1", 1, [0], "1", [0], [2], FLAG_OWN_OFFER, "titan supersyn 1l"],
    ["m1", 2, [1], "1", [5], [], OWN, "mobilube 75w-90 1l"],
  ]),
});

test("текстовий фільтр: усі слова в одній картці, разом з брендом", () => {
  assert.equal(withText.hasText, true);
  assert.equal(index.hasText, false, "старий індекс без назв");
  assert.deepEqual(searchStockIndex(withText, { text: "titan 1l" }, ALL).docIds, ["f1"]);
  assert.deepEqual(searchStockIndex(withText, { text: "castrol 5w-30" }, ALL).docIds, ["c1", "c4"]);
  assert.deepEqual(searchStockIndex(withText, { text: "  TITAN  " }, ALL).docIds, ["f5", "f1"]);
  assert.deepEqual(searchStockIndex(withText, { text: "нічого такого" }, ALL).docIds, []);
});

test("текст: артикул без роздільників і поєднання з параметрами та лічильниками", () => {
  assert.deepEqual(searchStockIndex(withText, { text: "p999g12" }, ALL).docIds, ["c4"]);
  const result = searchStockIndex(withText, { text: "titan", viscosity: ["SAE:5W-40"] }, ALL);
  assert.deepEqual(result.docIds, ["f5"]);
  assert.equal(count(result.brands, "name", "Fuchs"), 1);
  assert.equal(count(result.brands, "name", "Castrol"), 0, "лічильники брендів враховують текст");
});

test("текст рахується як вибір і має чип", () => {
  const sel = { text: "titan", brands: ["Fuchs"] };
  assert.equal(stockSearchCount(sel), 2);
  const chips = stockSearchChips(sel);
  assert.equal(chips[0].label, "«titan»");
  assert.deepEqual(chips[0].patch, { text: "" });
});
