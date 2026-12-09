const test = require("node:test");
const assert = require("node:assert/strict");
const { groupMasterBrands } = require("./articleKey");

test("бренди зводяться до одного рядка незалежно від регістру і пробілів", () => {
  const cards = [
    { brand: "Castrol", id: "1" },
    { brand: "CASTROL ", id: "2" },
    { brand: "Castrol", id: "3" },
    { brand: "FUCHS", id: "4" },
  ];
  assert.deepEqual(groupMasterBrands(cards), [
    { name: "Castrol", cards: 3 },
    { name: "FUCHS", cards: 1 },
  ]);
});

test("порожні бренди пропускаються, порядок за алфавітом", () => {
  const cards = [{ brand: "" }, { id: "x" }, { brand: "Zic" }, { brand: "Aral" }, { brand: "Мобіл" }];
  assert.deepEqual(groupMasterBrands(cards).map((item) => item.name), ["Мобіл", "Aral", "Zic"]);
  assert.deepEqual(groupMasterBrands(null), []);
});
