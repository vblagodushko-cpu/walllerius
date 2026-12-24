import test from "node:test";
import assert from "node:assert/strict";
import {
  NO_DIRECTION,
  directionOptions,
  rowMatchesDirection,
  sumOwed,
} from "./receivablesDirection.js";

const rows = [
  { clientId: "1", address: "Мукачево", owed: { UAH: 100, EUR: 10 } },
  { clientId: "2", address: " Ужгород ", owed: { EUR: 5.555 } },
  { clientId: "3", address: "Мукачево", owed: { UAH: 20.1 } },
  { clientId: "4", address: "", owed: { UAH: 7 } },
];

test("напрями збираються без дублів і сортуються", () => {
  assert.deepEqual(directionOptions(rows), {
    directions: ["Мукачево", "Ужгород"],
    hasEmpty: true,
  });
});

test("фільтр лишає лише вибраний напрям", () => {
  assert.equal(rowMatchesDirection(rows[0], "Мукачево"), true);
  assert.equal(rowMatchesDirection(rows[1], "Мукачево"), false);
  assert.equal(rowMatchesDirection(rows[1], "Ужгород"), true);
  assert.equal(rowMatchesDirection(rows[3], NO_DIRECTION), true);
  assert.equal(rowMatchesDirection(rows[0], NO_DIRECTION), false);
  assert.equal(rowMatchesDirection(rows[0], ""), true);
});

test("сума боргу рахується лише по відфільтрованих рядках", () => {
  const mukachevo = rows.filter((row) => rowMatchesDirection(row, "Мукачево"));
  assert.deepEqual(sumOwed(mukachevo), { UAH: 120.1, EUR: 10 });
});
