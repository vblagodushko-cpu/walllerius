const test = require("node:test");
const assert = require("node:assert/strict");
const { toleranceTagsForQuery, canonicalFromAlias, choicesFor, sortChoices, BRAND_ORDER, categoryKind, profileCategory } = require("./shared/toleranceResolve.cjs");
const { normalizeToleranceTags, parseToleranceTags, tolerancePromptCatalog } = require("./shared/tolerances.js");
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
    ["WSS-M2C913-C", "WSS-M2C913-D", "WSS-M2C917-A", "WSS-M2C934-B", "WSS-M2C946-A", "WSS-M2C948-B", "WSS-M2C950-A"]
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
  assert.ok(choicesFor("GM").some((choice) => choice.kind === "engine"));
  assert.ok(choicesFor("GM").some((choice) => choice.id === "DEXRON-III" && choice.kind === "gear"));
  assert.equal(choicesFor("ACEA").every((choice) => choice.kind === "engine"), true);
});

test("розширені коди імпорту зводяться до кнопок", () => {
  assert.ok(toleranceTagsForQuery("G055175").includes("VW:G055175"));
  assert.ok(toleranceTagsForQuery("G060175").includes("VW:G055175"));
  assert.ok(toleranceTagsForQuery("G052529").includes("VW:G055529"));
  assert.ok(toleranceTagsForQuery("G055512").includes("VW:G052512"));
  assert.ok(toleranceTagsForQuery("DEXRON III").includes("GM:DEXRON-III"));
  assert.ok(toleranceTagsForQuery("ATF WS").includes("TOYOTA:ATF-WS"));
  assert.ok(toleranceTagsForQuery("DCTF-1").includes("BMW:DCTF-1"));
  assert.ok(normalizeToleranceTags(["API:TC", "JASO:FB", "ASTM:D3306", "BS:6580", "NLGI:2", "VOLVO:VDS-3"]).includes("API:TC"));
  assert.deepEqual(
    normalizeToleranceTags(["ACEA:A5", "ACEA:B5"]).sort(),
    ["ACEA:A5", "ACEA:B5"].sort()
  );
  assert.ok(choicesFor("ACEA").find((choice) => choice.id === "A5/B5").codes.includes("A5"));
  assert.ok(choicesFor("ACEA").find((choice) => choice.id === "A3/B4").codes.includes("A3"));
  assert.equal(choicesFor("ACEA").find((choice) => choice.id === "A3/B3").codes.includes("A3"), false);
  assert.deepEqual(normalizeToleranceTags(["VW:G12+"]), ["VW:G12+"]);
  assert.deepEqual(normalizeToleranceTags(["VW:G12++"]), ["VW:G12++"]);
  assert.deepEqual(normalizeToleranceTags(["BMW:DCTF-1+"]), ["BMW:DCTF-1+"]);
  assert.deepEqual(normalizeToleranceTags(["CHRYSLER:ATF+4"]), ["CHRYSLER:ATF+4"]);
  assert.deepEqual(toleranceTagsForQuery("G12+").filter((tag) => tag.startsWith("VW:G12")), ["VW:G12+"]);
  assert.deepEqual(toleranceTagsForQuery("ATF+4"), ["CHRYSLER:ATF+4"]);
  assert.deepEqual(toleranceTagsForQuery("GF-6A"), ["ILSAC:GF-6A"]);
  assert.deepEqual(toleranceTagsForQuery("GF-6"), ["ILSAC:GF-6"]);
  assert.equal(categoryKind("Пластичне мастило"), "grease");
  assert.equal(categoryKind("Охолоджуюча рідина"), "coolant");
  assert.equal(profileCategory("adblue"), "AdBlue");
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

test("каталог для AI містить нові допуски і парсер їх читає", () => {
  const catalog = tolerancePromptCatalog();
  ["CHRYSLER", "PSA", "VOLVO", "TOYOTA", "HYUNDAI", "NISSAN", "HONDA", "AISIN", "ALLISON", "VOITH", "ASTM", "NLGI", "G12+", "G12++", "ATF+4"].forEach((token) => {
    assert.ok(catalog.includes(token), token);
  });
  assert.deepEqual(parseToleranceTags("CHRYSLER ATF+4, VW G12+, NLGI 2, ASTM D3306, TOYOTA ATF-WS").sort(), [
    "ASTM:D3306",
    "CHRYSLER:ATF+4",
    "NLGI:2",
    "TOYOTA:ATF-WS",
    "VW:G12+",
  ]);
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
