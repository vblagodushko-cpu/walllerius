import {
  BRAND_ORDER,
  canonicalFromAlias,
  categoryKind,
  profileCategory,
  choicesFor,
  orderedCodes,
  sortChoices,
  toleranceTagsForQuery,
} from "../../functions/shared/toleranceResolve.cjs";

export { BRAND_ORDER, profileCategory, toleranceTagsForQuery };

export const TOLERANCE_SYSTEMS = {
  ACEA: {
    label: "ACEA",
    options: ["A1/B1", "A3/B3", "A3/B4", "A5/B5", "A7/B7", "B4", "C1", "C2", "C3", "C4", "C5", "C6", "E4", "E6", "E7", "E9", "E11"],
  },
  API: {
    label: "API",
    options: ["TA", "TB", "TC", "CC", "CD", "SG", "SH", "SJ", "SL", "SM", "SN", "SN-PLUS", "SP", "CF", "CF-4", "CG-4", "CH-4", "CI-4", "CJ-4", "CK-4", "FA-4", "GL-4", "GL-5", "MT-1"],
  },
  ILSAC: {
    label: "ILSAC",
    options: ["GF-4", "GF-5", "GF-6", "GF-6A", "GF-6B"],
  },
  JASO: {
    label: "JASO",
    options: ["MA", "MA2", "MB", "FB", "FC", "FD", "DH-1", "DH-2", "DL-1", "GLV-1", "M315-1A", "M315-1A-LV"],
  },
  MB: {
    label: "Mercedes-Benz",
    options: [
      "226.5", "228.3", "228.31", "228.5", "229.1", "229.3", "229.5", "229.31", "229.51", "229.52", "229.61", "229.71", "229.72",
      "235.0", "235.1", "235.7", "235.10", "235.17", "235.73", "235.74",
      "236.1", "236.2", "236.3", "236.5", "236.7", "236.9", "236.11", "236.12", "236.14", "236.15", "236.17", "236.20", "236.22", "236.24", "236.41", "236.82",
      "239.21", "239.41", "239.71", "239.72",
      "264.0", "265.1",
      "325.0", "325.3", "325.5", "325.6",
      "345.0",
    ],
  },
  VW: {
    label: "Volkswagen",
    options: [
      "500.00", "501.01", "502.00", "503.00", "503.01", "504.00", "505.00", "505.01",
      "506.00", "506.01", "507.00", "508.00", "509.00", "511", "511.00",
      "G11", "G12", "G12+", "G12++", "G13", "G12EVO",
      "TL-774", "774-C", "774-D", "774-F", "774-G", "774-J", "774-L",
    ],
  },
  BMW: {
    label: "BMW",
    options: ["LL-01", "LL-01FE", "LL-04", "LL-12FE", "LL-14FE+", "LL-17FE+", "LL-19FE", "G3", "DCTF-1", "DCTF-1+", "DCTF-2", "ATF-3", "ATF-3+", "ATF-4", "ATF-7", "DTF-1"],
  },
  RENAULT: {
    label: "Renault",
    options: ["RN0700", "RN0710", "RN0720", "RN17", "RN17FE", "RLD-2", "RLD-3", "RLD-4", "CVT-CK", "CVT-DK", "CVT-FK", "DW5"],
  },
  FORD: {
    label: "Ford",
    options: [
      "WSS-M2C913-C", "WSS-M2C913-D", "WSS-M2C934-B", "WSS-M2C946-A", "WSS-M2C948-B", "WSS-M2C950-A", "WSS-M2C917-A",
      "WSS-M2C200-C3", "WSS-M2C200-D2", "WSS-M2C204-A", "WSS-M2C204-A2", "WSS-M2C218-A1", "WSS-M2C933-A", "WSS-M2C936-A", "WSS-M2C938-A", "WSS-M2C949-A",
      "WSS-M97B44-D",
      "MERCON", "MERCON-V", "MERCON-LV", "MERCON-SP", "MERCON-ULV",
    ],
  },
  PORSCHE: {
    label: "Porsche",
    options: ["A40", "C20", "C30", "C40"],
  },
  GM: {
    label: "GM / Opel",
    options: [
      "DEXOS1", "DEXOS1-GEN2", "DEXOS2", "DEXOS3", "DEXOS4", "DEXOS-D",
      "DEXRON-IID", "DEXRON-III", "DEXRON-IIIH", "DEXRON-VI", "DEXRON-ULV", "DEX-CVT",
    ],
  },
  ZF: {
    label: "ZF",
    options: [
      "TE-ML-01", "TE-ML-02", "TE-ML-02B", "TE-ML-02K", "TE-ML-02L",
      "TE-ML-03", "TE-ML-03E", "TE-ML-04", "TE-ML-04D",
      "TE-ML-05", "TE-ML-05A", "TE-ML-05F", "TE-ML-08", "TE-ML-09",
      "TE-ML-11", "TE-ML-11A", "TE-ML-11B",
      "TE-ML-12", "TE-ML-14", "TE-ML-14A", "TE-ML-14B",
      "TE-ML-16", "TE-ML-16K", "TE-ML-16L", "TE-ML-17", "TE-ML-17C", "TE-ML-17E",
      "TE-ML-18", "TE-ML-19B", "TE-ML-21", "TE-ML-21A", "TE-ML-21F", "TE-ML-28",
    ],
  },
  MAN: {
    label: "MAN",
    options: ["341", "342", "324", "339", "M3275", "M3277", "M3289", "M3477", "M3677", "M3775", "3477", "3677"],
  },
  CHRYSLER: {
    label: "Chrysler / Mopar",
    options: ["MS-6395", "ATF+4", "MS-9602"],
  },
  PSA: {
    label: "PSA / Stellantis",
    options: ["B71-2312", "B71-2340", "S71-2710", "9734-S2"],
  },
  VOLVO: {
    label: "Volvo",
    options: ["VDS-3", "VDS-4.5", "VDS-5"],
  },
  TOYOTA: {
    label: "Toyota / Lexus",
    options: ["ATF-WS", "ATF-T-IV", "CVT-FE"],
  },
  HYUNDAI: {
    label: "Hyundai / Kia",
    options: ["ATF-SP-III", "ATF-SP-IV", "SP-CVT1", "PSF-3"],
  },
  NISSAN: {
    label: "Nissan / Infiniti",
    options: ["NS-1", "NS-2", "NS-3", "MATIC-C", "MATIC-D", "MATIC-J", "MATIC-S", "MATIC-P"],
  },
  HONDA: {
    label: "Honda / Acura",
    options: ["ATF-DW-1", "ATF-Z1", "HCF-2"],
  },
  AISIN: {
    label: "Aisin Warner",
    options: ["AW-1", "AW-2"],
  },
  ALLISON: {
    label: "Allison",
    options: ["C-4", "TES-389"],
  },
  VOITH: {
    label: "Voith",
    options: ["H55.6335", "H55.6336"],
  },
  ASTM: {
    label: "ASTM",
    options: ["D3306", "D4985", "D2570"],
  },
  BS: {
    label: "British Standard",
    options: ["6580"],
  },
  NLGI: {
    label: "NLGI",
    options: ["00/000", "2", "3", "3/2"],
  },
  DOT: {
    label: "DOT",
    options: ["3", "4", "4-LV", "5", "5.1"],
  },
  ISO: {
    label: "ISO",
    options: ["4925", "22241", "7308", "46", "32", "12925-1", "6743-4"],
  },
  SAE: {
    label: "SAE",
    options: ["J1703", "J1704", "J2360"],
  },
};

Object.keys(TOLERANCE_SYSTEMS).forEach((system) => {
  const ordered = orderedCodes(system);
  if (!ordered.length) return;
  const options = TOLERANCE_SYSTEMS[system].options;
  options.forEach((code) => {
    if (!ordered.includes(code)) ordered.push(code);
  });
  options.splice(0, options.length, ...ordered);
});

/** Кнопки фільтра. У товарі лишаються окремі теги, кнопка збігається з будь-яким із codes. */
export const VW_FILTER_CHOICES = choicesFor("VW") || [];

export function toleranceFilterChoices(system, category) {
  const catalog = choicesFor(system);
  const options = TOLERANCE_SYSTEMS[system]?.options || [];
  if (!catalog) {
    return options.map((code) => ({ id: code, label: code, codes: [code] }));
  }
  const kind = categoryKind(category);
  let source = catalog;
  if (kind) {
    source = catalog.filter((choice) => {
      if (choice.kind === kind) return true;
      // ГПК в прайсі лежить у «Трансмісійна олива»
      if (kind === "gear" && choice.kind === "hydraulic" && choice.group === "Руль") return true;
      // ISO VG у індустріальних оливах, без гальмівного ISO 4925
      if (kind === "industrial" && choice.kind === "hydraulic" && choice.group === "Гідравліка") return true;
      return false;
    });
  }
  source = sortChoices(source);
  return source.map((choice) => ({
    id: choice.id,
    label: choice.label,
    codes: choice.codes,
    title: choice.title,
    group: choice.group || "",
  }));
}

export function toleranceButtonLabel(system, code) {
  const choice = (choicesFor(system) || []).find((item) => item.id.toUpperCase() === String(code || "").toUpperCase());
  if (!choice) return `${system} ${code}`;
  return `${system} ${choice.label}`;
}

/** Підпис групи над чіпами. Одна група теж має назву: Антифриз, Руль. */
export function groupToleranceChoices(choices) {
  const list = Array.isArray(choices) ? choices : [];
  if (!list.some((choice) => choice.group)) return [{ name: "", choices: list }];
  const groups = [];
  list.forEach((choice) => {
    const name = choice.group || "";
    const last = groups[groups.length - 1];
    if (last && last.name === name) last.choices.push(choice);
    else groups.push({ name, choices: [choice] });
  });
  return groups;
}

export function expandToleranceFilterTag(tag) {
  const raw = String(tag || "").trim().toUpperCase();
  const index = raw.indexOf(":");
  if (index <= 0) return [];
  const system = raw.slice(0, index);
  const code = raw.slice(index + 1);
  const choice = (choicesFor(system) || []).find((item) => item.id.toUpperCase() === code);
  const codes = choice ? choice.codes : [code];
  return codes.map((item) => `${system}:${String(item).toUpperCase()}`);
}

export const TOLERANCE_FILTER_PROFILES = {
  "Оливи моторні": ["VW", "MB", "BMW", "PORSCHE", "FORD", "GM", "RENAULT", "MAN", "VOLVO", "CHRYSLER", "PSA", "ACEA", "API", "ILSAC", "JASO"],
  "Оливи трансмісійні": ["VW", "MB", "BMW", "FORD", "GM", "ZF", "MAN", "API", "SAE", "JASO", "TOYOTA", "HYUNDAI", "NISSAN", "HONDA", "AISIN", "ALLISON", "VOITH", "CHRYSLER", "PSA", "RENAULT"],
  "Гальмівні та гідравлічні рідини": ["VW", "MB", "DOT", "ISO", "SAE"],
  "Охолоджуючі рідини": ["VW", "MB", "FORD", "MAN", "ASTM", "BS"],
  "Пластичні мастила": ["NLGI"],
  "Індустріальні оливи": ["ISO"],
  "AdBlue": ["ISO"],
};

export function buildToleranceTag(system, code) {
  return `${String(system).toUpperCase()}:${String(code).toUpperCase()}`;
}

export function normalizeToleranceTagsInput(value) {
  const items = Array.isArray(value)
    ? value
    : String(value || "").split(/[\n,;]+/);
  const tags = new Set();
  items.forEach((item) => {
    const match = String(item || "").trim().toUpperCase().match(/^([A-Z0-9-]{2,16})\s*[:：]\s*(.+)$/);
    if (!match) return;
    const system = match[1];
    if (!TOLERANCE_SYSTEMS[system]) return;
    const code = canonicalFromAlias(system, match[2]) || match[2].trim().replace(/\s+/g, "-");
    if (!code) return;
    tags.add(`${system}:${code}`);
  });
  return Array.from(tags).slice(0, 50);
}

export function formatToleranceTags(tags) {
  return (Array.isArray(tags) ? tags : []).join(", ");
}

/** Системи з профілів усіх категорій товару, без повторів. Порожньо — категорії без профілю. */
export function toleranceSystemsForCategories(categories) {
  const preferred = [];
  (Array.isArray(categories) ? categories : []).forEach((category) => {
    const profile = TOLERANCE_FILTER_PROFILES[profileCategory(category)];
    if (!profile) return;
    profile.forEach((id) => {
      if (!preferred.includes(id)) preferred.push(id);
    });
  });
  return preferred.sort((left, right) => {
    const leftRank = BRAND_ORDER.indexOf(left);
    const rightRank = BRAND_ORDER.indexOf(right);
    return (leftRank < 0 ? BRAND_ORDER.length : leftRank) - (rightRank < 0 ? BRAND_ORDER.length : rightRank);
  });
}

/** Категорія для кнопок: моторні, коробки, гідравліка й антифриз не змішуємо. */
export function toleranceChoiceCategory(categories) {
  const names = (Array.isArray(categories) ? categories : []).map((category) => String(category || "").trim());
  const kinds = [...new Set(names.map((name) => categoryKind(name)).filter(Boolean))];
  if (kinds.length !== 1) return "";
  return names.find((name) => categoryKind(name) === kinds[0]) || "";
}

export function toleranceGroupsFromTags(tags) {
  return Array.from(
    new Set(
      (Array.isArray(tags) ? tags : [])
        .map((tag) => String(tag || "").split(":")[0])
        .filter((system) => TOLERANCE_SYSTEMS[system])
    )
  );
}
