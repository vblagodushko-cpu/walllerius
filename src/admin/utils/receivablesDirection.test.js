import test from "node:test";
import assert from "node:assert/strict";
import {
  NO_DIRECTION,
  directionOptions,
  listReceivableRows,
  receivableSortValue,
  rowMatchesDirection,
  sumCredit,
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

const balanceRows = [
  { clientId: "debt", owed: { UAH: 100 }, credit: {} },
  { clientId: "credit", owed: {}, credit: { EUR: 40.555 } },
  { clientId: "mixed", owed: { UAH: 15 }, credit: { EUR: 8 } },
  { clientId: "zero", owed: {}, credit: {} },
];

test("без галочки лишаються лише боржники", () => {
  assert.deepEqual(
    listReceivableRows(balanceRows, false).map((row) => row.clientId),
    ["debt", "mixed"],
  );
});

test("з галочкою додаються клієнти з переплатою", () => {
  assert.deepEqual(
    listReceivableRows(balanceRows, true).map((row) => row.clientId),
    ["debt", "credit", "mixed"],
  );
});

test("сума переплат округлюється до копійок", () => {
  assert.deepEqual(sumCredit(balanceRows), { EUR: 48.56 });
});

test("сортування ставить переплату після боргу", () => {
  assert.equal(receivableSortValue(balanceRows[0], "UAH", true), 100);
  assert.equal(receivableSortValue(balanceRows[1], "EUR", true), -40.555);
  assert.equal(receivableSortValue(balanceRows[1], "EUR", false), 0);
  assert.equal(receivableSortValue(balanceRows[2], "UAH", true), 15);
});
