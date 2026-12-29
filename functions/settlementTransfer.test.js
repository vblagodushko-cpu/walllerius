const test = require("node:test");
const assert = require("node:assert/strict");
const { pickCurrentOwner, sumLedgerBalance } = require("./settlementTransfer");

test("з двох копій документа лишається свіжіша", () => {
  const winner = pickCurrentOwner([
    { clientId: "486", updatedAt: "2026-11-13T09:00:17.295Z" },
    { clientId: "147", updatedAt: "2026-11-13T11:00:07.113Z" },
  ]);
  assert.equal(winner.clientId, "147");
});

test("сальдо журналу дорівнює сумі delta", () => {
  assert.equal(sumLedgerBalance([{ delta: 5882.69 }, { delta: -5886 }]), -3.31);
});
