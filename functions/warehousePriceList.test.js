const test = require("node:test");
const assert = require("node:assert/strict");
const { generateCsvFromProducts, warehouseStandardPrice } = require("./warehousePriceList");

function product(id, stock, prices, name = "Олива ELF EVOLUTION FULLTECH FE 5w30 5л.") {
  return {
    brand: "ELF",
    id,
    name,
    offers: [{ supplier: "Мій склад", stock, publicPrices: prices }],
  };
}

test("стандартний прайс бере ту саму ціну 1, що показує каталог", async () => {
  const csv = await generateCsvFromProducts(
    [product("213935", 50, { "ціна 1": 34.24, роздріб: 48.45 })],
    "ціна 1"
  );
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.match(csv, /"ELF","213935","Олива ELF EVOLUTION FULLTECH FE 5w30 5л.","50","34.24"/);
  assert.equal(warehouseStandardPrice({ publicPrices: { "ціна 1": 34.24 } }, "ціна 1"), 34.24);
});

test("нульовий залишок і чужий постачальник у прайс складу не потрапляють", async () => {
  const csv = await generateCsvFromProducts(
    [
      product("213935", 0, { "ціна 1": 34.24 }),
      {
        brand: "ELF",
        id: "999",
        name: "Партнер",
        offers: [{ supplier: "VLD", stock: 10, publicPrices: { "ціна 1": 35.64 } }],
      },
    ],
    "ціна 1"
  );
  assert.equal(csv.includes("213935"), false);
  assert.equal(csv.includes("999"), false);
});
