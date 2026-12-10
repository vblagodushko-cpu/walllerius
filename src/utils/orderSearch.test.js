import test from "node:test";
import assert from "node:assert/strict";
import { filterOrders, orderTimeMs, presetRange, rangeFromDates, statusFacets } from "./orderSearch.js";

const sec = (iso) => ({ seconds: Math.floor(new Date(iso).getTime() / 1000) });

const orders = [
  { id: "a", orderNumber: 1187, status: "Завершено", createdAt: sec("2026-11-19"), items: [
    { name: "Fuchs TITAN GT1 PRO C3 5w30 1L", brand: "FUCHS", id: "601889196" },
    { name: "Антифриз G12 5л", brand: "Hepu", id: "P999-G12" },
  ] },
  { id: "b", orderNumber: 1098, status: "Нове", createdAt: sec("2026-11-06"), items: [
    { name: "Олива Castrol Magnatec 5w40 4л", brand: "Castrol", id: "15C9D0" },
  ] },
  { id: "c", orderNumber: 662, status: "Завершено", createdAt: sec("2025-08-20"), items: [
    { name: "Titan Truck 10w40", brand: "Fuchs", id: "601000001" },
  ] },
];

test("без тексту й статусів повертає все", () => {
  assert.equal(filterOrders(orders, {}).length, 3);
});

test("пошук за назвою, брендом і артикулом", () => {
  assert.deepEqual(filterOrders(orders, { query: "magnatec" }).map((r) => r.order.id), ["b"]);
  assert.deepEqual(filterOrders(orders, { query: "fuchs" }).map((r) => r.order.id), ["a", "c"]);
  assert.deepEqual(filterOrders(orders, { query: "601889196" }).map((r) => r.order.id), ["a"]);
});

test("всі слова запиту мають бути в одній позиції", () => {
  assert.deepEqual(filterOrders(orders, { query: "fuchs 5w30" }).map((r) => r.order.id), ["a"]);
  assert.equal(filterOrders(orders, { query: "fuchs антифриз" }).length, 0);
});

test("артикул шукається без урахування розділювачів і регістру", () => {
  assert.deepEqual(filterOrders(orders, { query: "p999g12" }).map((r) => r.order.id), ["a"]);
  assert.deepEqual(filterOrders(orders, { query: "15c9d0" }).map((r) => r.order.id), ["b"]);
});

test("збіглі позиції повертаються для підсвітки", () => {
  const [hit] = filterOrders(orders, { query: "g12" });
  assert.equal(hit.matched.length, 1);
  assert.equal(hit.matched[0].id, "P999-G12");
});

test("номер замовлення шукається тільки точним збігом одного слова", () => {
  assert.deepEqual(filterOrders(orders, { query: "1098" }).map((r) => r.order.id), ["b"]);
  assert.equal(filterOrders(orders, { query: "109" }).length, 0);
});

test("текст і статус поєднуються через І", () => {
  assert.deepEqual(filterOrders(orders, { query: "fuchs", statuses: new Set(["Нове"]) }).length, 0);
  assert.deepEqual(filterOrders(orders, { statuses: new Set(["Нове"]) }).map((r) => r.order.id), ["b"]);
});

test("статуси і час замовлення", () => {
  assert.deepEqual(statusFacets(orders).map((s) => [s.status, s.count]), [["Завершено", 2], ["Нове", 1]]);
  assert.equal(orderTimeMs({}), 0);
  assert.ok(orderTimeMs(orders[0]) > 0);
});

test("період: межі дня, порядок дат і ліміт 12 місяців", () => {
  const ok = rangeFromDates("2026-01-01", "2026-04-01");
  assert.equal(new Date(ok.fromMs).getHours(), 0);
  assert.equal(new Date(ok.toMs).getHours(), 23);
  assert.equal(new Date(ok.toMs).getMonth(), 3);
  assert.ok(rangeFromDates("2026-04-01", "2026-01-01").error);
  assert.ok(rangeFromDates("", "2026-01-01").error);
  assert.ok(rangeFromDates("2024-01-01", "2026-01-01").error);
  assert.ok(rangeFromDates("2026-02-30", "2026-03-01").error);
  assert.ok(!rangeFromDates("2025-12-10", "2026-12-10").error);
});

test("швидкі періоди", () => {
  const now = new Date(2026, 11, 10);
  assert.deepEqual(presetRange("month", now), ["2026-12-01", "2026-12-10"]);
  assert.deepEqual(presetRange("3m", now), ["2026-09-10", "2026-12-10"]);
  assert.deepEqual(presetRange("year", now), ["2025-12-10", "2026-12-10"]);
});
