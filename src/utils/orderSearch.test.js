import test from "node:test";
import assert from "node:assert/strict";
import { brandFacets, brandKey, filterOrders, orderTimeMs, periodStartMs, statusFacets } from "./orderSearch.js";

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

test("порожні фільтри повертають усе", () => {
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

test("номер замовлення теж шукається", () => {
  assert.deepEqual(filterOrders(orders, { query: "1098" }).map((r) => r.order.id), ["b"]);
});

test("бренд, статус і період поєднуються через І", () => {
  const fuchs = new Set([brandKey("Fuchs")]);
  assert.deepEqual(filterOrders(orders, { brands: fuchs }).map((r) => r.order.id), ["a", "c"]);
  assert.deepEqual(filterOrders(orders, { brands: fuchs, statuses: new Set(["Нове"]) }).length, 0);
  const since = periodStartMs(12, new Date("2026-12-10").getTime());
  assert.deepEqual(filterOrders(orders, { brands: fuchs, sinceMs: since }).map((r) => r.order.id), ["a"]);
});

test("бренди зводяться незалежно від регістру, лічильник по замовленнях", () => {
  const facets = brandFacets(orders, {});
  const fuchs = facets.find((f) => f.key === "fuchs");
  assert.equal(fuchs.count, 2);
  assert.equal(facets.length, 3);
});

test("лічильник бренду не залежить від вибору брендів, але враховує запит", () => {
  const withQuery = brandFacets(orders, { query: "titan" });
  assert.deepEqual(withQuery.map((f) => [f.key, f.count]), [["fuchs", 2]]);
});

test("вибраний бренд без збігів лишається у списку з нулем", () => {
  const facets = brandFacets(orders, { query: "magnatec", selected: new Set(["fuchs"]) });
  assert.equal(facets.find((f) => f.key === "fuchs").count, 0);
  assert.equal(facets.find((f) => f.key === "fuchs").active, true);
});

test("статуси і час замовлення", () => {
  assert.deepEqual(statusFacets(orders).map((s) => [s.status, s.count]), [["Завершено", 2], ["Нове", 1]]);
  assert.equal(orderTimeMs({}), 0);
  assert.ok(orderTimeMs(orders[0]) > 0);
  assert.equal(periodStartMs(0), 0);
});
