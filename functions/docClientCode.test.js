const test = require("node:test");
const assert = require("node:assert/strict");
const { resolveDocClientCode } = require("./docClientCode");

test("клієнт не може підставити чужий код", () => {
  const result = resolveDocClientCode({
    isAdmin: false,
    uid: "21",
    authCode: "21",
    requestedClientId: "77",
  });
  assert.deepEqual(result, { code: "21", asAdmin: false });
});

test("адмін відкриває накладну вибраного клієнта", () => {
  const result = resolveDocClientCode({
    isAdmin: true,
    uid: "google-admin",
    authCode: "",
    requestedClientId: "414",
  });
  assert.deepEqual(result, { code: "414", asAdmin: true });
});

test("адмін із порожнім кодом лишається на своєму uid", () => {
  const result = resolveDocClientCode({
    isAdmin: true,
    uid: "google-admin",
    authCode: "",
    requestedClientId: "  ",
  });
  assert.equal(result.code, "google-admin");
  assert.equal(result.asAdmin, false);
});

test("некоректний код клієнта для адміна відхиляється", () => {
  const result = resolveDocClientCode({
    isAdmin: true,
    uid: "google-admin",
    authCode: "",
    requestedClientId: "../clients",
  });
  assert.equal(result.error, "invalid");
});
