const test = require("node:test");
const assert = require("node:assert/strict");
const { toleranceTagsForQuery, canonicalFromAlias, choicesFor, sortChoices, BRAND_ORDER, categoryKind, profileCategory } = require("./shared/toleranceResolve.cjs");
const { normalizeToleranceTags } = require("./shared/tolerances");
const { matchMasterPhrase } = require("./articleKey");

test("номер тари VAG зводиться до тега групи", () => {
  assert.deepEqual(toleranceTagsForQuery("g052182a2"), ["VW:G052182"]);
  assert.deepEqual(toleranceTagsForQuery("G 052 182 A2"), ["VW:G052182"]);
  assert.deepEqual(toleranceTagsForQuery("G052182A1/A2"), ["VW:G052182"]);
  assert.equal(canonicalFromAlias("VW", "G 052 182 A2"), "G052182");
});

test("G 052 145 A1 і A2 лишаються різними оливами", () => {
  assert.deepEqual(toleranceTagsForQuery("G052145A1"), ["VW:G052145X"]);
  assert.deepEqual(toleranceTagsForQuery("G 052 145 A2"), ["VW:G052145Y"]);
});

test("номер іншого бренда веде на допуск тієї самої оливи", () => {
  assert.ok(toleranceTagsForQuery("83222305397").includes("VW:G055162"));
  assert.ok(toleranceTagsForQuery("MB-APPROVAL 236.17").includes("MB:236.17"));
  assert.ok(toleranceTagsForQuery("WSSM2C948B").includes("FORD:WSS-M2C948-B"));
  assert.ok(toleranceTagsForQuery("WSS-M2C218-A1").includes("FORD:WSS-M2C218-A1"));
  assert.deepEqual(toleranceTagsForQuery("WSSM2C218"), []);
  assert.ok(toleranceTagsForQuery("ZF000722").includes("ZF:TE-ML-02B"));
  assert.ok(toleranceTagsForQuery("999.917.080.00").includes("ZF:TE-ML-11"));
  assert.ok(toleranceTagsForQuery("83222413512").includes("BMW:G3"));
});

test("коробка, антифриз і кермо не змішуються з моторними", () => {
  const gear = choicesFor("VW").filter((choice) => choice.kind === "gear").map((choice) => choice.group);
  assert.ok(gear.includes("МКПП"));
  assert.ok(gear.includes("DSG"));
  assert.ok(gear.includes("АКПП"));
  assert.equal(choicesFor("VW").some((choice) => choice.kind === "engine" && choice.group), false);
  const coolant = choicesFor("VW").filter((choice) => choice.kind === "coolant");
  assert.ok(coolant.length > 0);
  assert.ok(coolant.every((choice) => choice.group === "Антифриз"));
  const steer = choicesFor("VW").filter((choice) => choice.kind === "hydraulic");
  assert.deepEqual(steer.map((choice) => choice.id), ["G002000", "G004000", "G004012"]);
  assert.ok(steer.every((choice) => choice.group === "Руль"));
  assert.equal(choicesFor("MB").find((choice) => choice.id === "345.0").group, "Руль");
});

test("бренди і допуски йдуть одним порядком", () => {
  assert.deepEqual(BRAND_ORDER.slice(0, 7), ["VW", "MB", "BMW", "PORSCHE", "FORD", "GM", "RENAULT"]);
  const vw = sortChoices(choicesFor("VW")).map((choice) => choice.group || "моторні");
  const firstGear = vw.indexOf("МКПП");
  assert.ok(vw.indexOf("Антифриз") < firstGear);
  assert.ok(firstGear < vw.indexOf("DSG"));
  assert.ok(vw.indexOf("DSG") < vw.indexOf("АКПП"));
  assert.ok(vw.indexOf("АКПП") < vw.lastIndexOf("Руль"));
  assert.deepEqual(
    choicesFor("FORD").filter((choice) => choice.kind === "engine").map((choice) => choice.id),
    ["WSS-M2C913-C", "WSS-M2C913-D", "WSS-M2C934-B", "WSS-M2C948-B", "WSS-M2C950-A"]
  );
  assert.deepEqual(
    choicesFor("API").filter((choice) => choice.kind === "gear").map((choice) => choice.group),
    ["МКПП", "МКПП", "Мости"]
  );
  assert.equal(choicesFor("BMW").find((choice) => choice.id === "G3").group, "Мости");
  assert.equal(choicesFor("FORD").find((choice) => choice.id === "WSS-M2C936-A").group, "DSG");
  assert.equal(choicesFor("FORD").find((choice) => choice.id === "MERCON-LV").group, "АКПП");
  assert.equal(choicesFor("MAN").find((choice) => choice.id === "341").group, "МКПП");
  assert.equal(choicesFor("MAN").find((choice) => choice.id === "M3275").kind, "engine");
  assert.equal(choicesFor("DOT").every((choice) => choice.group === "Гальма"), true);
  assert.equal(choicesFor("GM").every((choice) => choice.kind === "engine"), true);
  assert.equal(choicesFor("ACEA").every((choice) => choice.kind === "engine"), true);
});

test("тег з номером тари зберігається без суфікса", () => {
  assert.deepEqual(normalizeToleranceTags(["VW:G 052 182 A2"]), ["VW:G052182"]);
  assert.deepEqual(normalizeToleranceTags(["FORD:WSS-M2C218-A1"]), ["FORD:WSS-M2C218-A1"]);
});

test("пошук майстра знаходить оливу за номером запчастини", () => {
  const cards = [
    { brand: "FUCHS", id: "FFL-2", correctName: "TITAN FFL-2", toleranceTags: ["VW:G052182"] },
    { brand: "CASTROL", id: "OTHER", correctName: "EDGE", toleranceTags: ["VW:504.00"] },
  ];
  assert.deepEqual(matchMasterPhrase(cards, "g052182a2").hits.map((item) => item.id), ["FFL-2"]);
  assert.deepEqual(matchMasterPhrase(cards, "fuchs G 052 182 A2").hits.map((item) => item.id), ["FFL-2"]);
  assert.deepEqual(matchMasterPhrase(cards, "castrol G 052 182").hits.map((item) => item.id), []);
});

test("категорії з бази зводяться до профілю допусків", () => {
  assert.equal(categoryKind("Моторні\u00a0оливи"), "engine");
  assert.equal(categoryKind("Вантажні дизельні оливи"), "engine");
  assert.equal(categoryKind("Мото"), "engine");
  assert.equal(categoryKind("Трансмісійна олива"), "gear");
  assert.equal(categoryKind("Гальмівна рідина"), "hydraulic");
  assert.equal(categoryKind("Охолоджуюча рідина"), "coolant");
  assert.equal(categoryKind("Оливи моторні"), "engine");
  assert.equal(profileCategory(" моторні  оливи "), "Оливи моторні");
  assert.equal(categoryKind("Фільтра"), "");
});
