const test = require("node:test");
const assert = require("node:assert/strict");
const { balanceAfterRemovingPayment } = require("./ukrModules/settlements");

test("знята оплата прибирає переплату зі старого клієнта", () => {
  assert.equal(balanceAfterRemovingPayment(-5886, -5886), 0);
});

test("знята оплата повертає борг, який вона закривала", () => {
  assert.equal(balanceAfterRemovingPayment(-3.31, -5886), 5882.69);
});
