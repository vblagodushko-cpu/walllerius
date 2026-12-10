const { canonicalFromAlias, orderedCodes } = require("./toleranceResolve.cjs");

const TOLERANCE_SYSTEMS = {
  ACEA: {
    label: "ACEA",
    aliases: ["ACEA"],
    options: ["A1/B1", "A3/B3", "A3/B4", "A5/B5", "A7/B7", "B4", "C1", "C2", "C3", "C4", "C5", "C6", "E4", "E6", "E7", "E9", "E11"],
    codePattern: /^(?:A\d\/B\d|A\d|B\d|C\d|E\d{1,2})$/i,
  },
  API: {
    label: "API",
    aliases: ["API"],
    options: ["TA", "TB", "TC", "CC", "CD", "SG", "SH", "SJ", "SL", "SM", "SN", "SN-PLUS", "SP", "CF", "CF-4", "CG-4", "CH-4", "CI-4", "CJ-4", "CK-4", "FA-4", "GL-4", "GL-5", "MT-1"],
    codePattern: /^(?:S[A-Z]|SN-?PLUS|C[A-Z](?:-\d)?|T[ABC]|GL-\d|MT-\d|FA-\d)$/i,
  },
  ILSAC: {
    label: "ILSAC",
    aliases: ["ILSAC"],
    options: ["GF-4", "GF-5", "GF-6", "GF-6A", "GF-6B"],
    codePattern: /^GF-\d[A-Z]?$/i,
  },
  JASO: {
    label: "JASO",
    aliases: ["JASO"],
    options: ["MA", "MA2", "MB", "FB", "FC", "FD", "DH-1", "DH-2", "DL-1", "GLV-1", "M315-1A", "M315-1A-LV"],
    codePattern: /^(?:MA2?|MB|F[BCD]|D[HL]-\d|GLV-1|M315-1A(?:-LV)?)$/i,
  },
  MB: {
    label: "Mercedes-Benz",
    aliases: ["MB", "MB APPROVAL", "MB-APPROVAL", "MERCEDES", "MERCEDES-BENZ", "MERCEDES BENZ"],
    options: [
      "226.5", "228.3", "228.31", "228.5", "229.1", "229.3", "229.5", "229.31", "229.51", "229.52", "229.61", "229.71", "229.72",
      "235.0", "235.1", "235.7", "235.10", "235.17", "235.73", "235.74",
      "236.1", "236.2", "236.3", "236.5", "236.7", "236.9", "236.11", "236.12", "236.14", "236.15", "236.17", "236.20", "236.22", "236.24", "236.41", "236.82",
      "239.21", "239.41", "239.71", "239.72",
      "264.0", "265.1",
      "325.0", "325.3", "325.5", "325.6",
      "345.0",
    ],
    codePattern: /^(?:2(?:2[689]|3[569])\.\d{1,2}|264\.0|265\.1|345\.0)$/i,
  },
  VW: {
    label: "Volkswagen",
    aliases: ["VW", "VOLKSWAGEN", "AUDI", "VAG"],
    options: [
      "500.00", "501.01", "502.00", "503.00", "503.01", "504.00", "505.00", "505.01",
      "506.00", "506.01", "507.00", "508.00", "509.00", "511", "511.00",
      "G11", "G12", "G12+", "G12++", "G13", "G12EVO",
      "TL-774", "774-C", "774-D", "774-F", "774-G", "774-J", "774-L",
    ],
    codePattern: /^(?:50\d\.\d{2}|501\.50|511(?:\.00)?|G\d{5,6}[A-Z]?|G50|G51|TL\d{3,5}|G\d{2}(?:EVO)?\+{0,2}|TL-?774(?:-[A-Z])?|774-[A-Z])$/i,
  },
  BMW: {
    label: "BMW",
    aliases: ["BMW", "BMW LONGLIFE", "LONGLIFE"],
    options: ["LL-01", "LL-01FE", "LL-04", "LL-12FE", "LL-14FE+", "LL-17FE+", "LL-19FE", "G3", "DCTF-1", "DCTF-1+", "DCTF-2", "ATF-3", "ATF-3+", "ATF-4", "ATF-7", "DTF-1"],
    codePattern: /^(?:LL-?\d{2}(?:FE\+?)?|G3|DCTF-\d\+?|ATF-\d\+?|DTF-\d)$/i,
  },
  RENAULT: {
    label: "Renault",
    aliases: ["RENAULT", "RN"],
    options: ["RN0700", "RN0710", "RN0720", "RN17", "RN17FE", "RLD-2", "RLD-3", "RLD-4", "CVT-CK", "CVT-DK", "CVT-FK", "DW5"],
    codePattern: /^(?:RN-?\d{2,4}(?:FE)?|RN17(?:FE)?|RLD-\d|CVT-[CDF]K|DW5)$/i,
  },
  FORD: {
    label: "Ford",
    aliases: ["FORD", "WSS", "MERCON"],
    options: [
      "WSS-M2C913-C", "WSS-M2C913-D", "WSS-M2C934-B", "WSS-M2C946-A", "WSS-M2C948-B", "WSS-M2C950-A", "WSS-M2C917-A",
      "WSS-M2C200-C3", "WSS-M2C200-D2", "WSS-M2C204-A", "WSS-M2C204-A2", "WSS-M2C218-A1", "WSS-M2C933-A", "WSS-M2C936-A", "WSS-M2C938-A", "WSS-M2C949-A",
      "WSS-M97B44-D",
      "MERCON", "MERCON-V", "MERCON-LV", "MERCON-SP", "MERCON-ULV",
    ],
    codePattern: /^(?:WSS-M(?:2C|97B)\d{3,4}-[A-Z]\d?|MERCON(?:-[A-Z]+)?)$/i,
  },
  PORSCHE: {
    label: "Porsche",
    aliases: ["PORSCHE"],
    options: ["A40", "C20", "C30", "C40"],
    codePattern: /^(?:A40|C20|C30|C40)$/i,
  },
  GM: {
    label: "GM / Opel",
    aliases: ["GM", "OPEL", "DEXOS", "DEXRON"],
    options: [
      "DEXOS1", "DEXOS1-GEN2", "DEXOS2", "DEXOS3", "DEXOS4", "DEXOS-D",
      "DEXRON-IID", "DEXRON-III", "DEXRON-IIIH", "DEXRON-VI", "DEXRON-ULV", "DEX-CVT",
    ],
    codePattern: /^(?:DEXOS[A-Z0-9-]*|DEXRON(?:-[A-Z0-9]+)?|DEX-CVT)$/i,
  },
  ZF: {
    label: "ZF",
    aliases: ["ZF", "ZF TE-ML", "TE-ML"],
    options: [
      "TE-ML-01", "TE-ML-02", "TE-ML-02B", "TE-ML-02K", "TE-ML-02L",
      "TE-ML-03", "TE-ML-03E", "TE-ML-04", "TE-ML-04D",
      "TE-ML-05", "TE-ML-05A", "TE-ML-05F", "TE-ML-08", "TE-ML-09",
      "TE-ML-11", "TE-ML-11A", "TE-ML-11B",
      "TE-ML-12", "TE-ML-14", "TE-ML-14A", "TE-ML-14B",
      "TE-ML-16", "TE-ML-16K", "TE-ML-16L", "TE-ML-17", "TE-ML-17C", "TE-ML-17E",
      "TE-ML-18", "TE-ML-19B", "TE-ML-21", "TE-ML-21A", "TE-ML-21F", "TE-ML-28",
    ],
    codePattern: /^(?:TE-?ML-?)?\d{2}[A-Z]?$/i,
  },
  MAN: {
    label: "MAN",
    aliases: ["MAN"],
    options: ["341", "342", "324", "339", "283", "3477", "3677", "M3275", "M3277", "M3289", "M3477", "M3677", "M3775"],
    codePattern: /^(?:M?\d{3,4})$/i,
  },
  CHRYSLER: {
    label: "Chrysler / Mopar",
    aliases: ["CHRYSLER", "MOPAR"],
    options: ["MS-6395", "ATF+4", "MS-9602"],
    codePattern: /^(?:MS-?\d{4}|ATF\+4)$/i,
  },
  PSA: {
    label: "PSA / Stellantis",
    aliases: ["PSA", "PEUGEOT", "CITROEN"],
    options: ["B71-2312", "B71-2340", "S71-2710", "9734-S2"],
    codePattern: /^(?:B71-\d{4}|S71-\d{4}|9734-S2)$/i,
  },
  VOLVO: {
    label: "Volvo",
    aliases: ["VOLVO", "VDS"],
    options: ["VDS-3", "VDS-4.5", "VDS-5"],
    codePattern: /^VDS-\d(?:\.\d)?$/i,
  },
  TOYOTA: {
    label: "Toyota / Lexus",
    aliases: ["TOYOTA", "LEXUS"],
    options: ["ATF-WS", "ATF-T-IV", "CVT-FE"],
    codePattern: /^(?:ATF-?(?:WS|T-?IV)|CVT-?FE)$/i,
  },
  HYUNDAI: {
    label: "Hyundai / Kia",
    aliases: ["HYUNDAI", "KIA", "MOBIS"],
    options: ["ATF-SP-III", "ATF-SP-IV", "SP-CVT1", "PSF-3"],
    codePattern: /^(?:ATF-?SP-?(?:III|IV)|SP-?CVT1|PSF-3)$/i,
  },
  NISSAN: {
    label: "Nissan / Infiniti",
    aliases: ["NISSAN", "INFINITI"],
    options: ["NS-1", "NS-2", "NS-3", "MATIC-C", "MATIC-D", "MATIC-J", "MATIC-S", "MATIC-P"],
    codePattern: /^(?:NS-[123]|MATIC-[CDJSP])$/i,
  },
  HONDA: {
    label: "Honda / Acura",
    aliases: ["HONDA", "ACURA"],
    options: ["ATF-DW-1", "ATF-Z1", "HCF-2"],
    codePattern: /^(?:ATF-?(?:DW-?1|Z1)|HCF-2)$/i,
  },
  AISIN: {
    label: "Aisin Warner",
    aliases: ["AISIN", "AISIN WARNER", "AW"],
    options: ["AW-1", "AW-2"],
    codePattern: /^AW-\d$/i,
  },
  ALLISON: {
    label: "Allison",
    aliases: ["ALLISON"],
    options: ["C-4", "TES-389"],
    codePattern: /^(?:C-4|TES-\d+)$/i,
  },
  VOITH: {
    label: "Voith",
    aliases: ["VOITH"],
    options: ["H55.6335", "H55.6336"],
    codePattern: /^H55\.\d+$/i,
  },
  ASTM: {
    label: "ASTM",
    aliases: ["ASTM"],
    options: ["D3306", "D4985", "D2570"],
    codePattern: /^D\d{4}$/i,
  },
  BS: {
    label: "British Standard",
    aliases: ["BS"],
    options: ["6580"],
    codePattern: /^\d{4}$/i,
  },
  NLGI: {
    label: "NLGI",
    aliases: ["NLGI"],
    options: ["00/000", "2", "3", "3/2"],
    codePattern: /^(?:\d{1,2}(?:\/\d{1,3})?)$/i,
  },
  DOT: {
    label: "DOT",
    aliases: ["DOT"],
    options: ["3", "4", "4-LV", "5", "5.1"],
    codePattern: /^(?:3|4|4-?LV|5|5\.1)$/i,
  },
  ISO: {
    label: "ISO",
    aliases: ["ISO"],
    options: ["4925", "22241", "7308", "46", "32", "12925-1", "6743-4"],
    codePattern: /^\d{2,5}(?:-\d)?$/i,
  },
  SAE: {
    label: "SAE",
    aliases: ["SAE"],
    options: ["J1703", "J1704", "J2360"],
    codePattern: /^J\d{4}$/i,
  },
};

const TOLERANCE_FILTER_PROFILES = {
  "Оливи моторні": ["VW", "MB", "BMW", "PORSCHE", "FORD", "GM", "RENAULT", "MAN", "VOLVO", "CHRYSLER", "PSA", "ACEA", "API", "ILSAC", "JASO"],
  "Оливи трансмісійні": ["VW", "MB", "BMW", "FORD", "GM", "ZF", "MAN", "API", "SAE", "JASO", "TOYOTA", "HYUNDAI", "NISSAN", "HONDA", "AISIN", "ALLISON", "VOITH", "CHRYSLER", "PSA", "RENAULT"],
  "Гальмівні та гідравлічні рідини": ["VW", "MB", "DOT", "ISO", "SAE"],
  "Охолоджуючі рідини": ["VW", "MB", "FORD", "MAN", "ASTM", "BS"],
  "Пластичні мастила": ["NLGI"],
  "Індустріальні оливи": ["ISO"],
  "AdBlue": ["ISO"],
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

function canonicalCode(system, rawCode) {
  const fromAlias = canonicalFromAlias(system, rawCode);
  if (fromAlias) return fromAlias;
  const code = String(rawCode || "")
    .trim()
    .toUpperCase()
    .replace(/[()]/g, "")
    .replace(/\s+/g, "-")
    .replace(/PLUS/g, "PLUS")
    .replace(/SN\+/g, "SN-PLUS")
    .replace(/^LL(\d)/, "LL-$1")
    .replace(/^RN-?(\d)/, "RN$1")
    .replace(/^WSS[-\s]?/, "WSS-")
    .replace(/^TE[-\s]?ML[-\s]?/, "TE-ML-");

  if (system === "API") return code.replace(/^SNPLUS$/, "SN-PLUS");
  if (system === "BMW") return code.replace(/^LL-(\d{2})-?FE/, "LL-$1FE");
  if (system === "VW") {
    return code
      .replace(/^(\d{3})(\d{2})$/, "$1.$2")
      .replace(/^TL-?774-?([A-Z])$/i, "774-$1")
      .replace(/^TL-?774$/i, "TL-774")
      .replace(/^G(\d{2})EVO$/i, "G$1EVO")
      .replace(/^G(\d{2})\+\+$/i, "G$1++")
      .replace(/^G(\d{2})\+$/i, "G$1+");
  }
  if (system === "ZF" && /^\d{2}[A-Z]?$/.test(code)) return `TE-ML-${code}`;
  if (system === "FORD" && /^M2C/i.test(code)) return `WSS-${code}`;
  return code;
}

function normalizeToleranceTag(value) {
  const match = String(value || "").trim().match(/^([A-Z0-9-]{2,16})\s*[:：]\s*(.+)$/i);
  if (!match) return null;
  const system = match[1].trim().toUpperCase();
  if (!TOLERANCE_SYSTEMS[system]) return null;
  const code = canonicalCode(system, match[2]);
  if (!isValidCode(system, code)) return null;
  return `${system}:${code}`;
}

function expandCodeParts(value) {
  const raw = String(value || "").trim();
  if (!raw) return [];
  return raw
    .split(/[,/]+/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function isValidCode(system, code) {
  const cfg = TOLERANCE_SYSTEMS[system];
  if (!cfg) return false;
  return cfg.options.includes(code) || cfg.codePattern.test(code);
}

function addTag(tags, system, rawCode) {
  expandCodeParts(rawCode).forEach((part) => {
    const code = canonicalCode(system, part);
    if (isValidCode(system, code)) tags.add(`${system}:${code}`);
  });
}

function parseToleranceTags(input) {
  const tags = new Set();
  const text = String(input || "").toUpperCase();
  if (!text.trim()) return [];

  const explicitTagRe = /([A-Z0-9-]{2,16})\s*[:：]\s*([A-Z0-9.+/-]+)/gi;
  let tagMatch;
  while ((tagMatch = explicitTagRe.exec(text))) {
    addTag(tags, tagMatch[1].toUpperCase(), tagMatch[2]);
  }

  Object.entries(TOLERANCE_SYSTEMS).forEach(([system, cfg]) => {
    cfg.aliases.forEach((alias) => {
      const escaped = alias.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
      const re = new RegExp(`\\b${escaped}\\b\\s*[:/-]?\\s*([A-Z0-9.+/-]{1,32})`, "gi");
      let match;
      while ((match = re.exec(text))) {
        addTag(tags, system, match[1]);
      }
    });
  });

  return Array.from(tags).slice(0, 50);
}

function normalizeToleranceTags(values) {
  const source = Array.isArray(values) ? values : String(values || "").split(/[\n,;]+/);
  const tags = new Set();
  source.forEach((value) => {
    const tag = normalizeToleranceTag(value);
    if (tag) tags.add(tag);
  });
  return Array.from(tags).slice(0, 50);
}

function tolerancePromptCatalog() {
  const systems = Object.entries(TOLERANCE_SYSTEMS).map(([system, cfg]) => (
    `${system} (${cfg.label}): ${cfg.options.join(", ")}`
  ));
  const groups = Object.entries(TOLERANCE_FILTER_PROFILES).map(([name, list]) => (
    `${name}: ${list.length ? list.join(", ") : "без допусків"}`
  ));
  return [
    "Пиши людським текстом «СИСТЕМА КОД», кілька значень через кому. Код бери лише звідси.",
    "Плюс обов'язковий: VW G12, VW G12+ і VW G12++ — різні. CHRYSLER ATF+4 не плутай з BMW ATF-4.",
    "Став лише допуски своєї групи товару.",
    ...systems,
    "Групи:",
    ...groups,
  ].join("\n");
}

function toleranceGroupsFromTags(tags) {
  const groups = new Set();
  (Array.isArray(tags) ? tags : []).forEach((tag) => {
    const group = String(tag || "").split(":")[0];
    if (TOLERANCE_SYSTEMS[group]) groups.add(group);
  });
  return Array.from(groups);
}

module.exports = {
  TOLERANCE_SYSTEMS,
  TOLERANCE_FILTER_PROFILES,
  parseToleranceTags,
  normalizeToleranceTag,
  normalizeToleranceTags,
  toleranceGroupsFromTags,
  tolerancePromptCatalog,
};
