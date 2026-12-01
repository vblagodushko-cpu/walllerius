/**
 * Бланк прайсу клієнта у форматі price_group_1.xlsx.
 * Код товару — product.id. Ціна євро рахується як на порталі.
 */
const ExcelJS = require("exceljs");

const VALID_PRICE_TYPES = ["роздріб", "ціна 1", "ціна 2", "ціна 3", "ціна опт"];
const WAREHOUSE_SUPPLIER = "Мій склад";
const ORDER_FILL = {
  type: "pattern",
  pattern: "solid",
  fgColor: { argb: "FFFFF2CC" },
};

function paintOrderCell(cell) {
  cell.fill = ORDER_FILL;
}

function findRule(pricingRules, type, brand, id, supplier) {
  if (!pricingRules || !Array.isArray(pricingRules.rules)) return null;
  for (const rule of pricingRules.rules) {
    if (rule.type === "product" && type === "product" && rule.brand === brand && rule.id === id) return rule;
    if (rule.type === "brand" && type === "brand" && rule.brand === brand) return rule;
    if (rule.type === "supplier" && type === "supplier" && rule.supplier === supplier) return rule;
  }
  return null;
}

/** Ціна в євро, як calculatePriceWithRules на порталі. */
function euroPrice(product, offer, pricingRules, defaultPriceGroup) {
  if (!offer || !offer.publicPrices) return 0;

  let priceGroup = defaultPriceGroup || "роздріб";
  let adjustment = 0;

  if (pricingRules && pricingRules.rules) {
    const productRule = findRule(pricingRules, "product", product.brand, product.id, null);
    const brandRule = productRule || findRule(pricingRules, "brand", product.brand, null, null);
    const rule = brandRule || findRule(pricingRules, "supplier", null, null, offer.supplier);
    if (rule) {
      if (rule.priceGroup) priceGroup = rule.priceGroup;
      adjustment = Number(rule.adjustment || 0);
    }
  }

  let basePrice = Number(offer.publicPrices[priceGroup]);
  if (!basePrice || basePrice <= 0) {
    basePrice = Number(offer.publicPrices["роздріб"]);
    if (!basePrice || basePrice <= 0) return 0;
  }

  let price = basePrice * (1 + adjustment / 100);
  const globalAdjustment = Number(pricingRules?.globalAdjustment || 0);
  if (globalAdjustment) price *= 1 + globalAdjustment / 100;
  return Math.ceil(price * 100) / 100;
}

function availableWarehouseStock(product, offer) {
  const stock = Number(offer?.stock);
  const base = Number.isFinite(stock) ? stock : 0;
  const reserved = Number(product?.warehouseReserved) || 0;
  return Math.max(0, base - reserved);
}

function compareText(a, b) {
  return String(a || "").localeCompare(String(b || ""), "uk", { sensitivity: "base" });
}

function sortPriceRows(rows) {
  return [...rows].sort((a, b) => {
    const byBrand = compareText(a.brand, b.brand);
    if (byBrand) return byBrand;
    const byName = compareText(a.name, b.name);
    if (byName) return byName;
    return compareText(a.code, b.code);
  });
}

function rowsFromProducts(products, { priceType, rules, rate }) {
  const type = VALID_PRICE_TYPES.includes(priceType) ? priceType : "роздріб";
  const uahRate = Number(rate);
  const rows = [];

  for (const product of products || []) {
    const offer = (product.offers || []).find((item) => item && item.supplier === WAREHOUSE_SUPPLIER);
    if (!offer) continue;
    const stock = availableWarehouseStock(product, offer);
    if (stock <= 0) continue;
    const eur = euroPrice(
      { brand: product.brand, id: product.id },
      offer,
      rules,
      type
    );
    if (!(eur > 0)) continue;
    const code = String(product.id || "").trim();
    if (!code) continue;
    rows.push({
      brand: String(product.brand || "").trim(),
      code,
      name: String(product.name || "").trim(),
      eur,
      uah: Math.round(eur * uahRate * 100) / 100,
      stock,
    });
  }

  return sortPriceRows(rows);
}

function kyivStamp(now = new Date()) {
  const parts = new Intl.DateTimeFormat("uk-UA", {
    timeZone: "Europe/Kyiv",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).formatToParts(now);
  const pick = (type) => parts.find((part) => part.type === type)?.value || "";
  const day = pick("day");
  const month = pick("month");
  const year = pick("year");
  return {
    label: `${day}.${month}.${year}`,
    fileName: `prajs-${year}-${month}-${day}.xlsx`,
  };
}

async function buildClientPriceWorkbook(rows, { formedOn } = {}) {
  const stamp = formedOn || kyivStamp();
  const wb = new ExcelJS.Workbook();
  wb.creator = "ROZA";
  wb.calcProperties = { fullCalcOnLoad: true };
  const ws = wb.addWorksheet("Страница 1");
  ws.columns = [
    { width: 16 },
    { width: 16 },
    { width: 42 },
    { width: 10 },
    { width: 12 },
    { width: 12 },
    { width: 12 },
    { width: 24 },
  ];

  const header = [
    "Бренд(група)",
    "Код",
    "Повна назва товару",
    "Заказ",
    "Ціна Євро",
    "Ціна грн.",
    "На складі",
    `Дата формув. ${stamp.label}`,
  ];
  ws.addRow(header);
  ws.getRow(1).font = { bold: true };
  paintOrderCell(ws.getCell("D1"));

  const last = rows.length ? rows.length + 2 : 2;
  const sumRow = ws.addRow([null, null, null, null, null, null, null, null]);
  if (rows.length) {
    sumRow.getCell(4).value = { formula: `SUM(D3:D${last})` };
    sumRow.getCell(8).value = { formula: `SUM(H3:H${last})` };
  } else {
    sumRow.getCell(4).value = 0;
    sumRow.getCell(8).value = 0;
  }
  sumRow.getCell(4).numFmt = "0";
  sumRow.getCell(8).numFmt = "0.00";
  paintOrderCell(sumRow.getCell(4));

  rows.forEach((row, index) => {
    const excelRow = index + 3;
    const added = ws.addRow([
      row.brand,
      row.code,
      row.name,
      null,
      row.eur,
      row.uah,
      row.stock,
      { formula: `D${excelRow}*E${excelRow}` },
    ]);
    paintOrderCell(added.getCell(4));
    added.getCell(5).numFmt = "0.00";
    added.getCell(6).numFmt = "0.00";
    added.getCell(7).numFmt = "0";
    added.getCell(8).numFmt = "0.00";
  });

  const buffer = await wb.xlsx.writeBuffer();
  return { buffer, fileName: stamp.fileName, label: stamp.label };
}

module.exports = {
  VALID_PRICE_TYPES,
  euroPrice,
  ORDER_FILL,
  rowsFromProducts,
  sortPriceRows,
  kyivStamp,
  buildClientPriceWorkbook,
};
