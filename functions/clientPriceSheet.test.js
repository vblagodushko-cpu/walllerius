const test = require("node:test");
const assert = require("node:assert/strict");
const ExcelJS = require("exceljs");
const { rowsFromProducts, buildClientPriceWorkbook, euroPrice, ORDER_FILL } = require("./clientPriceSheet");

function product(brand, id, name, stock, prices, reserved = 0) {
  return {
    brand,
    id,
    name,
    warehouseReserved: reserved,
    offers: [{ supplier: "Мій склад", stock, publicPrices: prices }],
  };
}

test("сортує бренди за алфавітом, усередині бренду — за назвою", () => {
  const rows = rowsFromProducts(
    [
      product("Mobil", "2", "Mobil 5W-40", 4, { "ціна 1": 10 }),
      product("Aral", "15F078", "Aral Blue 5L", 2, { "ціна 1": 20 }),
      product("aral", "15F077", "Aral Blue 1L", 3, { "ціна 1": 5 }),
      product("Castrol", "0", "Нуль", 0, { "ціна 1": 9 }),
    ],
    { priceType: "ціна 1", rules: null, rate: 50.4 }
  );
  assert.deepEqual(rows.map((row) => `${row.brand}|${row.name}`), [
    "aral|Aral Blue 1L",
    "Aral|Aral Blue 5L",
    "Mobil|Mobil 5W-40",
  ]);
  assert.equal(rows[0].uah, 252);
  assert.equal(rows[0].code, "15F077");
});

test("ціна клієнта і резерв складу", () => {
  const offer = { supplier: "Мій склад", publicPrices: { "ціна 1": 10, роздріб: 20 } };
  const price = euroPrice(
    { brand: "Aral", id: "1" },
    offer,
    { globalAdjustment: -10, rules: [{ type: "brand", brand: "Aral", priceGroup: "ціна 1", adjustment: 0 }] },
    "роздріб"
  );
  assert.equal(price, 9);
  const rows = rowsFromProducts(
    [product("Aral", "1", "Олива", 5, { "ціна 1": 10 }, 5)],
    { priceType: "ціна 1", rules: null, rate: 50 }
  );
  assert.equal(rows.length, 0);
});

test("бланк excel має шапку, суми і формулу рядка", async () => {
  const rows = rowsFromProducts(
    [product("BMW", "A1", "BMW oil", 6, { "ціна 1": 10.5 })],
    { priceType: "ціна 1", rules: null, rate: 50 }
  );
  const { buffer, fileName } = await buildClientPriceWorkbook(rows, {
    formedOn: { label: "01.12.2026", fileName: "prajs-2026-12-01.xlsx" },
  });
  assert.equal(fileName, "prajs-2026-12-01.xlsx");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const ws = wb.getWorksheet("Страница 1");
  assert.equal(ws.getCell("A1").value, "Бренд(група)");
  assert.equal(ws.getCell("H1").value, "Дата формув. 01.12.2026");
  assert.equal(ws.getCell("D2").value.formula, "SUM(D3:D3)");
  assert.equal(ws.getCell("H2").value.formula, "SUM(H3:H3)");
  assert.equal(ws.getCell("B3").value, "A1");
  assert.equal(ws.getCell("E3").value, 10.5);
  assert.equal(ws.getCell("F3").value, 525);
  assert.equal(ws.getCell("G3").value, 6);
  assert.equal(ws.getCell("D3").value, null);
  assert.equal(ws.getCell("D1").fill.fgColor.argb, ORDER_FILL.fgColor.argb);
  assert.equal(ws.getCell("D2").fill.fgColor.argb, ORDER_FILL.fgColor.argb);
  assert.equal(ws.getCell("D3").fill.fgColor.argb, ORDER_FILL.fgColor.argb);
  assert.equal(ws.getCell("E3").fill?.fgColor?.argb, undefined);
  assert.equal(ws.getCell("H3").value.formula, "D3*E3");
});
