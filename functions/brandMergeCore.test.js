const test = require("node:test");
const assert = require("node:assert/strict");
const {
  brandCacheDocId, planBrandMove, remapPricingRules, remapBrandList, buildBrandCacheRows,
} = require("./brandMergeCore");

const normalizeArticle = (v) => String(v ?? "").trim().toUpperCase().replace(/\s+/g, "").replace(/[^\w.-]/g, "");

test("brandCacheDocId дає той самий id, що й перебудова кешу", () => {
  assert.equal(brandCacheDocId("Mann Filter"), "mann filter");
  assert.equal(brandCacheDocId("A/B.C"), "a-b-c");
  assert.equal(brandCacheDocId("  TOTAL  "), "total");
});

test("planBrandMove: конфліктні артикули лишаються, решта переїжджає", () => {
  const { moves, conflicts } = planBrandMove({
    canonicalArticles: new Set(["W712", "HU7008"]),
    olds: [
      { brand: "MANN", items: [{ docId: "a", id: "w 712" }, { docId: "b", id: "C25114" }] },
      { brand: "Mann-Filter", items: [{ docId: "c", id: "c25114" }, { docId: "d", id: "W940" }] },
    ],
    normalizeArticle,
  });
  assert.deepEqual(moves.map((m) => m.docId), ["b", "d"]);
  assert.deepEqual(conflicts.map((m) => m.docId), ["a", "c"]);
});

test("remapPricingRules: переносить правила, не множить дублі", () => {
  const rules = [
    { type: "brand", brand: "MANN", priceGroup: "A", adjustment: 5 },
    { type: "brand", brand: "Mann", priceGroup: "B", adjustment: 3 },
    { type: "product", brand: "mann-filter", id: "W1", priceGroup: "A" },
    { type: "supplier", supplier: "X", priceGroup: "C" },
    { type: "brand", brand: "Bosch", priceGroup: "A" },
  ];
  const res = remapPricingRules(rules, new Set(["mann", "mann-filter"]), "Mann");
  assert.equal(res.moved, 1);
  assert.equal(res.dropped, 1);
  assert.deepEqual(res.rules.map((r) => `${r.type}:${r.brand || r.supplier}`), [
    "brand:Mann", "product:Mann", "supplier:X", "brand:Bosch",
  ]);
  assert.equal(res.rules[0].adjustment, 3);
});

test("remapBrandList: заміна без дублів і зі збереженням порядку", () => {
  const { list, changed } = remapBrandList(["Bosch", "MANN", "Mann", "Febi"], new Set(["mann"]), "Mann-Filter");
  assert.deepEqual(list, ["Bosch", "Mann-Filter", "Febi"]);
  assert.equal(changed, true);
  const same = remapBrandList(["Bosch"], new Set(["mann"]), "Mann");
  assert.equal(same.changed, false);
});

test("buildBrandCacheRows: синоніми групуються під канонічною назвою", () => {
  const rows = buildBrandCacheRows(
    new Map([["MANN", 5], ["Mann", 20], ["Mann-Filter", 3], ["Bosch", 7], ["BOSCH", 1]]),
    new Map([["mann", "Mann-Filter"]]),
  );
  const byName = Object.fromEntries(rows.map((r) => [r.name, r]));
  assert.equal(byName["Mann-Filter"].productCount, 28);
  assert.deepEqual(byName["Mann-Filter"].variants, ["MANN", "Mann", "Mann-Filter"]);
  assert.equal(byName.Bosch.name, "Bosch");
  assert.equal(byName.Bosch.productCount, 8);
  assert.equal(rows.length, 2);
});
