/**
 * Групи допусків і пошукові імена номерів запчастин.
 * Номер не стає окремим тегом: запит зводиться до тега кнопки.
 */
const CHOICES = {
  VW: [
    { id: "501.01", label: "501.01", kind: "engine", codes: ["501.01"] },
    { id: "502.00/505.00", label: "502.00/505.00", kind: "engine", codes: ["502.00", "505.00"] },
    { id: "503/506", label: "503/506", kind: "engine", title: "503.00, 503.01, 506.00, 506.01", codes: ["503.00", "503.01", "506.00", "506.01"] },
    { id: "504.00/507.00", label: "504.00/507.00", kind: "engine", codes: ["504.00", "507.00"] },
    { id: "505.01", label: "505.01", kind: "engine", codes: ["505.01"] },
    { id: "508.00/509.00", label: "508.00/509.00", kind: "engine", codes: ["508.00", "509.00"] },
    { id: "511.00", label: "511.00", kind: "engine", codes: ["511.00", "511"] },
    { id: "G11/774-C", label: "G11/774-C", kind: "coolant", group: "Антифриз", codes: ["G11", "774-C", "TL-774-C"] },
    { id: "G12/774-D", label: "G12/774-D", kind: "coolant", group: "Антифриз", codes: ["G12", "774-D", "TL-774-D"] },
    { id: "G12+/774-F", label: "G12+/774-F", kind: "coolant", group: "Антифриз", codes: ["G12+", "774-F", "TL-774-F"] },
    { id: "G12++/774-G", label: "G12++/774-G", kind: "coolant", group: "Антифриз", codes: ["G12++", "774-G", "TL-774-G"] },
    { id: "G13/774-J", label: "G13/774-J", kind: "coolant", group: "Антифриз", codes: ["G13", "774-J", "TL-774-J"] },
    { id: "G12evo/774-L", label: "G12evo/774-L", kind: "coolant", group: "Антифриз", codes: ["G12EVO", "774-L", "TL-774-L"] },
    { id: "TL-774", label: "TL 774", kind: "coolant", group: "Антифриз", title: "TL 774 без літери в картці", codes: ["TL-774"] },

    { id: "G052171", label: "G 052 171", kind: "gear", group: "МКПП", title: "TL 521 71", codes: ["G052171"], aliases: ["TL52171"] },
    { id: "G052178", label: "G 052 178", kind: "gear", group: "МКПП", title: "TL 521 78", codes: ["G052178"], aliases: ["TL52178"] },
    { id: "G052512", label: "G 052 512", kind: "gear", group: "МКПП", title: "TL 525 12, також сухий DSG; разом G 055 512", codes: ["G052512", "G055512"], aliases: ["TL52512"] },
    { id: "G052527", label: "G 052 527", kind: "gear", group: "МКПП", title: "TL 525 27", codes: ["G052527"], aliases: ["TL52527"] },
    { id: "G052726", label: "G 052 726", kind: "gear", group: "МКПП", title: "TL 726, разом G 055 726, G 060 726, G 070 726", codes: ["G052726", "G055726", "G060726", "G070726"], aliases: ["TL726"] },
    { id: "G052911", label: "G 052 911", kind: "gear", group: "МКПП", title: "VW 501.50", codes: ["G052911", "501.50"], aliases: ["50150"] },
    { id: "G005000", label: "G 005 000", kind: "gear", group: "МКПП", title: "G 005 000 05 і G 005 000 20", codes: ["G005000"], aliases: ["G00500005", "G00500020"] },

    { id: "G052145X", label: "G 052 145 X", kind: "gear", group: "Мости", title: "TL 521 45-X, тара A1", codes: ["G052145X"], aliases: ["G052145A1", "TL52145X"] },
    { id: "G052145Y", label: "G 052 145 Y", kind: "gear", group: "Мости", title: "TL 521 45-Y, тара A2", codes: ["G052145Y"], aliases: ["G052145A2", "TL52145Y"] },
    { id: "G052190", label: "G 052 190", kind: "gear", group: "Мости", title: "TL 521 90, разом G 055 190", codes: ["G052190", "G055190"], aliases: ["TL52190"] },
    { id: "G50", label: "G50 / G51", kind: "gear", group: "Мости", codes: ["G50", "G51"] },
    { id: "TL727", label: "TL 727", kind: "gear", group: "Мости", title: "Стара гіпоїдна, не TL 726", codes: ["TL727"] },

    { id: "G052182", label: "G 052 182", kind: "gear", group: "DSG", title: "TL 52 182, мокре 6-ст. DSG", codes: ["G052182"], aliases: ["TL52182"] },
    { id: "G055529", label: "G 055 529", kind: "gear", group: "DSG", title: "TL 52 529-C, разом G 052 529", codes: ["G055529", "G052529"], aliases: ["TL52529", "TL52529C"] },
    { id: "G055524", label: "G 055 524", kind: "gear", group: "DSG", title: "Разом G 052 524", codes: ["G055524", "G052524"], aliases: ["97109430702A", "00004321044"] },
    { id: "G053013", label: "G 053 013", kind: "gear", group: "DSG", codes: ["G053013"], aliases: ["83222433157"] },

    { id: "G052162", label: "G 052 162", kind: "gear", group: "АКПП", title: "TL 521 62", codes: ["G052162"], aliases: ["TL52162", "83222220442", "83229407807", "99991754700"] },
    { id: "G052990", label: "G 052 990", kind: "gear", group: "АКПП", title: "Разом G 055 025", codes: ["G052990", "G055025"] },
    { id: "G055005", label: "G 055 005", kind: "gear", group: "АКПП", codes: ["G055005"] },
    { id: "G055162", label: "G 055 162", kind: "gear", group: "АКПП", title: "Разом G 060 162", codes: ["G055162", "G060162"], aliases: ["83222305397", "83222289720", "83222152426"] },
    { id: "G055540", label: "G 055 540", kind: "gear", group: "АКПП", codes: ["G055540"] },
    { id: "G060540", label: "G 060 540", kind: "gear", group: "АКПП", title: "Разом G 053 001", codes: ["G060540", "G053001"] },
    { id: "G052533", label: "G 052 533", kind: "gear", group: "АКПП", title: "TL 52533", codes: ["G052533"], aliases: ["TL52533"] },

    { id: "G052180", label: "G 052 180", kind: "gear", group: "CVT", title: "TL 521 80", codes: ["G052180"], aliases: ["TL52180"] },
    { id: "G052516", label: "G 052 516", kind: "gear", group: "CVT", title: "TL 525 16", codes: ["G052516"], aliases: ["TL52516"] },

    { id: "G055015", label: "G 055 015", kind: "gear", group: "Роздатка", title: "Разом G 052 515 і G 055 515", codes: ["G055015", "G052515", "G055515"], aliases: ["83220397244", "83222409710", "00004330136", "00004330563"] },

    { id: "G055175", label: "G 055 175", kind: "gear", group: "Haldex", title: "Haldex Gen 2/4, разом G 060 175", codes: ["G055175", "G060175"] },

    { id: "G002000", label: "G 002 000", kind: "hydraulic", group: "Руль", title: "TL 52 146, CHF 11S", codes: ["G002000"], aliases: ["TL52146", "00004320333"] },
    { id: "G004000", label: "G 004 000", kind: "hydraulic", group: "Руль", title: "TL 52 146.01, CHF 202", codes: ["G004000"], aliases: ["TL5214601", "00004320656"] },
    { id: "G004012", label: "G 004 012", kind: "hydraulic", group: "Руль", title: "CHF 202", codes: ["G004012"], aliases: ["00004330574"] },
  ],
  MB: [
    { id: "226.5", label: "226.5", kind: "engine", codes: ["226.5"] },
    { id: "228.3", label: "228.3", kind: "engine", codes: ["228.3"] },
    { id: "228.31", label: "228.31", kind: "engine", codes: ["228.31"] },
    { id: "228.5", label: "228.5", kind: "engine", codes: ["228.5"] },
    { id: "229.1", label: "229.1", kind: "engine", codes: ["229.1"] },
    { id: "229.3", label: "229.3", kind: "engine", codes: ["229.3"] },
    { id: "229.5", label: "229.5", kind: "engine", codes: ["229.5"] },
    { id: "229.31", label: "229.31", kind: "engine", codes: ["229.31"] },
    { id: "229.51", label: "229.51", kind: "engine", codes: ["229.51"] },
    { id: "229.52", label: "229.52", kind: "engine", codes: ["229.52"] },
    { id: "229.61", label: "229.61", kind: "engine", codes: ["229.61"] },
    { id: "229.71", label: "229.71", kind: "engine", codes: ["229.71"] },
    { id: "229.72", label: "229.72", kind: "engine", codes: ["229.72"] },
    { id: "235.0", label: "235.0", kind: "gear", group: "Мости", codes: ["235.0"] },
    { id: "235.1", label: "235.1", kind: "gear", group: "Мости", codes: ["235.1"] },
    { id: "235.7", label: "235.7", kind: "gear", group: "Мости", codes: ["235.7"] },
    { id: "235.10", label: "235.10", kind: "gear", group: "Мости", codes: ["235.10"] },
    { id: "235.17", label: "235.17", kind: "gear", group: "Мости", codes: ["235.17"] },
    { id: "235.73", label: "235.73", kind: "gear", group: "Мости", codes: ["235.73"] },
    { id: "235.74", label: "235.74", kind: "gear", group: "Мости", codes: ["235.74"] },
    { id: "236.1", label: "236.1", kind: "gear", group: "АКПП", codes: ["236.1"] },
    { id: "236.2", label: "236.2", kind: "gear", group: "АКПП", codes: ["236.2"] },
    { id: "236.3", label: "236.3", kind: "gear", group: "АКПП", codes: ["236.3"] },
    { id: "236.5", label: "236.5", kind: "gear", group: "АКПП", codes: ["236.5"] },
    { id: "236.7", label: "236.7", kind: "gear", group: "АКПП", codes: ["236.7"] },
    { id: "236.9", label: "236.9", kind: "gear", group: "АКПП", codes: ["236.9"] },
    { id: "236.11", label: "236.11", kind: "gear", group: "АКПП", codes: ["236.11"] },
    { id: "236.12", label: "236.12", kind: "gear", group: "АКПП", codes: ["236.12"] },
    { id: "236.14", label: "236.14", kind: "gear", group: "АКПП", codes: ["236.14"] },
    { id: "236.15", label: "236.15", kind: "gear", group: "АКПП", codes: ["236.15"] },
    { id: "236.17", label: "236.17", kind: "gear", group: "АКПП", codes: ["236.17"] },
    { id: "236.20", label: "236.20", kind: "gear", group: "АКПП", codes: ["236.20"] },
    { id: "236.22", label: "236.22", kind: "gear", group: "АКПП", codes: ["236.22"] },
    { id: "236.24", label: "236.24", kind: "gear", group: "АКПП", codes: ["236.24"] },
    { id: "236.41", label: "236.41", kind: "gear", group: "АКПП", codes: ["236.41"] },
    { id: "236.82", label: "236.82", kind: "gear", group: "АКПП", codes: ["236.82"] },
    { id: "239.21", label: "239.21", kind: "gear", group: "Роздатка", codes: ["239.21"] },
    { id: "239.41", label: "239.41", kind: "gear", group: "Роздатка", codes: ["239.41"] },
    { id: "239.71", label: "239.71", kind: "gear", group: "Роздатка", codes: ["239.71"] },
    { id: "239.72", label: "239.72", kind: "gear", group: "Роздатка", codes: ["239.72"] },
    { id: "264.0", label: "264.0", kind: "grease", group: "Інше", codes: ["264.0"] },
    { id: "265.1", label: "265.1", kind: "grease", group: "Інше", codes: ["265.1"] },
    { id: "325.0", label: "325.0", kind: "coolant", group: "Антифриз", codes: ["325.0"] },
    { id: "325.3", label: "325.3", kind: "coolant", group: "Антифриз", codes: ["325.3"] },
    { id: "325.5", label: "325.5", kind: "coolant", group: "Антифриз", codes: ["325.5"] },
    { id: "325.6", label: "325.6", kind: "coolant", group: "Антифриз", codes: ["325.6"] },
    { id: "345.0", label: "345.0", kind: "hydraulic", group: "Руль", title: "CHF, підсилювач керма", codes: ["345.0"] },
  ],
  BMW: [
    { id: "LL-01", label: "LL-01", kind: "engine", codes: ["LL-01"] },
    { id: "LL-01FE", label: "LL-01FE", kind: "engine", codes: ["LL-01FE"] },
    { id: "LL-04", label: "LL-04", kind: "engine", codes: ["LL-04"] },
    { id: "LL-12FE", label: "LL-12FE", kind: "engine", codes: ["LL-12FE"] },
    { id: "LL-14FE+", label: "LL-14FE+", kind: "engine", codes: ["LL-14FE+"] },
    { id: "LL-17FE+", label: "LL-17FE+", kind: "engine", codes: ["LL-17FE+"] },
    { id: "LL-19FE", label: "LL-19FE", kind: "engine", codes: ["LL-19FE"] },
    { id: "G3", label: "G3", kind: "gear", group: "Мости", title: "83 22 2 413 512, 83 22 2 471 423, 83 22 2 460 180", codes: ["G3"], aliases: ["83222413512", "83222471423", "83222460180"] },
    { id: "DCTF-1", label: "DCTF-1", kind: "gear", group: "DSG", codes: ["DCTF-1", "DCTF-1+"] },
    { id: "DCTF-2", label: "DCTF-2", kind: "gear", group: "DSG", codes: ["DCTF-2"] },
    { id: "ATF-3", label: "ATF-3", kind: "gear", group: "АКПП", codes: ["ATF-3", "ATF-3+"] },
    { id: "ATF-4", label: "ATF-4", kind: "gear", group: "АКПП", codes: ["ATF-4"] },
    { id: "ATF-7", label: "ATF-7", kind: "gear", group: "АКПП", codes: ["ATF-7"] },
    { id: "DTF-1", label: "DTF-1", kind: "gear", group: "АКПП", codes: ["DTF-1"] },
  ],
  FORD: [
    { id: "WSS-M2C913-C", label: "WSS-M2C913-C", kind: "engine", codes: ["WSS-M2C913-C"] },
    { id: "WSS-M2C913-D", label: "WSS-M2C913-D", kind: "engine", codes: ["WSS-M2C913-D"] },
    { id: "WSS-M2C917-A", label: "WSS-M2C917-A", kind: "engine", codes: ["WSS-M2C917-A"] },
    { id: "WSS-M2C934-B", label: "WSS-M2C934-B", kind: "engine", codes: ["WSS-M2C934-B"] },
    { id: "WSS-M2C946-A", label: "WSS-M2C946-A", kind: "engine", codes: ["WSS-M2C946-A"] },
    { id: "WSS-M2C948-B", label: "WSS-M2C948-B", kind: "engine", codes: ["WSS-M2C948-B"] },
    { id: "WSS-M2C950-A", label: "WSS-M2C950-A", kind: "engine", codes: ["WSS-M2C950-A"] },
    { id: "WSS-M97B44-D", label: "WSS-M97B44-D", kind: "coolant", group: "Антифриз", codes: ["WSS-M97B44-D"] },
    { id: "WSS-M2C200-C3", label: "WSS-M2C200-C3", kind: "gear", group: "МКПП", codes: ["WSS-M2C200-C3"] },
    { id: "WSS-M2C200-D2", label: "WSS-M2C200-D2", kind: "gear", group: "МКПП", codes: ["WSS-M2C200-D2"] },
    { id: "WSS-M2C204-A", label: "WSS-M2C204-A", kind: "gear", group: "Руль", codes: ["WSS-M2C204-A", "WSS-M2C204-A2"] },
    { id: "WSS-M2C218-A1", label: "WSS-M2C218-A1", kind: "gear", group: "DSG", codes: ["WSS-M2C218-A1"] },
    { id: "WSS-M2C936-A", label: "WSS-M2C936-A", kind: "gear", group: "DSG", codes: ["WSS-M2C936-A"], aliases: ["83222147477", "83222148578", "83222148579", "83222446673", "83220440214"] },
    { id: "WSS-M2C933-A", label: "WSS-M2C933-A", kind: "gear", group: "CVT", codes: ["WSS-M2C933-A"] },
    { id: "WSS-M2C938-A", label: "WSS-M2C938-A", kind: "gear", group: "АКПП", codes: ["WSS-M2C938-A"] },
    { id: "WSS-M2C949-A", label: "WSS-M2C949-A", kind: "gear", group: "АКПП", codes: ["WSS-M2C949-A"] },
    { id: "MERCON", label: "MERCON", kind: "gear", group: "АКПП", codes: ["MERCON"] },
    { id: "MERCON-V", label: "MERCON V", kind: "gear", group: "АКПП", codes: ["MERCON-V"] },
    { id: "MERCON-LV", label: "MERCON LV", kind: "gear", group: "АКПП", codes: ["MERCON-LV"] },
    { id: "MERCON-SP", label: "MERCON SP", kind: "gear", group: "АКПП", codes: ["MERCON-SP"] },
    { id: "MERCON-ULV", label: "MERCON ULV", kind: "gear", group: "АКПП", codes: ["MERCON-ULV"] },
  ],
  ZF: [
    { id: "TE-ML-02B", label: "TE-ML 02B", kind: "gear", group: "МКПП", codes: ["TE-ML-02B"], aliases: ["02B", "ZF000722"] },
    { id: "TE-ML-02K", label: "TE-ML 02K", kind: "gear", group: "МКПП", codes: ["TE-ML-02K"], aliases: ["02K"] },
    { id: "TE-ML-02L", label: "TE-ML 02L", kind: "gear", group: "МКПП", codes: ["TE-ML-02L"], aliases: ["02L"] },
    { id: "TE-ML-11", label: "TE-ML 11", kind: "gear", group: "DSG", title: "МКПП і подвійне зчеплення", codes: ["TE-ML-11"], aliases: ["11", "ZF004743", "99991708000", "83222167666"] },
    { id: "TE-ML-11A", label: "TE-ML 11A", kind: "gear", group: "DSG", codes: ["TE-ML-11A"], aliases: ["11A"] },
    { id: "TE-ML-11B", label: "TE-ML 11B", kind: "gear", group: "DSG", codes: ["TE-ML-11B"], aliases: ["11B"] },
    { id: "TE-ML-18", label: "TE-ML 18", kind: "gear", group: "МКПП", codes: ["TE-ML-18"], aliases: ["18"] },
    { id: "TE-ML-01", label: "TE-ML 01", kind: "gear", group: "МКПП", codes: ["TE-ML-01"] },
    { id: "TE-ML-02", label: "TE-ML 02", kind: "gear", group: "МКПП", codes: ["TE-ML-02"] },
    { id: "TE-ML-04D", label: "TE-ML 04D", kind: "gear", group: "АКПП", codes: ["TE-ML-04D"], aliases: ["04D"] },
    { id: "TE-ML-09", label: "TE-ML 09", kind: "gear", group: "АКПП", codes: ["TE-ML-09"], aliases: ["09"] },
    { id: "TE-ML-14A", label: "TE-ML 14A", kind: "gear", group: "АКПП", codes: ["TE-ML-14A"], aliases: ["14A"] },
    { id: "TE-ML-14B", label: "TE-ML 14B", kind: "gear", group: "АКПП", codes: ["TE-ML-14B"], aliases: ["14B"] },
    { id: "TE-ML-03", label: "TE-ML 03", kind: "gear", group: "АКПП", codes: ["TE-ML-03"] },
    { id: "TE-ML-03E", label: "TE-ML 03E", kind: "gear", group: "АКПП", codes: ["TE-ML-03E"], aliases: ["03E"] },
    { id: "TE-ML-14", label: "TE-ML 14", kind: "gear", group: "АКПП", codes: ["TE-ML-14"] },
    { id: "TE-ML-05", label: "TE-ML 05", kind: "gear", group: "Мости", codes: ["TE-ML-05"] },
    { id: "TE-ML-05A", label: "TE-ML 05A", kind: "gear", group: "Мости", codes: ["TE-ML-05A"], aliases: ["05A"] },
    { id: "TE-ML-05F", label: "TE-ML 05F", kind: "gear", group: "Мости", codes: ["TE-ML-05F"], aliases: ["05F"] },
    { id: "TE-ML-21", label: "TE-ML 21", kind: "gear", group: "Мости", codes: ["TE-ML-21"] },
    { id: "TE-ML-21A", label: "TE-ML 21A", kind: "gear", group: "Мости", codes: ["TE-ML-21A"], aliases: ["21A"] },
    { id: "TE-ML-21F", label: "TE-ML 21F", kind: "gear", group: "Мости", codes: ["TE-ML-21F"], aliases: ["21F"] },
    { id: "TE-ML-12", label: "TE-ML 12", kind: "gear", group: "Інше", codes: ["TE-ML-12"] },
    { id: "TE-ML-04", label: "TE-ML 04", kind: "gear", group: "Інше", title: "Суднові коробки", codes: ["TE-ML-04"] },
    { id: "TE-ML-08", label: "TE-ML 08", kind: "gear", group: "Інше", codes: ["TE-ML-08"] },
    { id: "TE-ML-16", label: "TE-ML 16", kind: "gear", group: "Інше", codes: ["TE-ML-16"] },
    { id: "TE-ML-16K", label: "TE-ML 16K", kind: "gear", group: "Інше", codes: ["TE-ML-16K"], aliases: ["16K"] },
    { id: "TE-ML-16L", label: "TE-ML 16L", kind: "gear", group: "Інше", codes: ["TE-ML-16L"], aliases: ["16L"] },
    { id: "TE-ML-17", label: "TE-ML 17", kind: "gear", group: "Інше", codes: ["TE-ML-17"] },
    { id: "TE-ML-17C", label: "TE-ML 17C", kind: "gear", group: "Інше", codes: ["TE-ML-17C"], aliases: ["17C"] },
    { id: "TE-ML-17E", label: "TE-ML 17E", kind: "gear", group: "Інше", codes: ["TE-ML-17E"], aliases: ["17E"] },
    { id: "TE-ML-19B", label: "TE-ML 19B", kind: "gear", group: "Інше", codes: ["TE-ML-19B"], aliases: ["19B"] },
    { id: "TE-ML-28", label: "TE-ML 28", kind: "gear", group: "Інше", codes: ["TE-ML-28"] },
  ],
  PORSCHE: [
    { id: "A40", label: "A40", kind: "engine", codes: ["A40"] },
    { id: "C20", label: "C20", kind: "engine", codes: ["C20"] },
    { id: "C30", label: "C30", kind: "engine", codes: ["C30"] },
    { id: "C40", label: "C40", kind: "engine", codes: ["C40"] },
  ],
  JASO: [
    { id: "GLV-1", label: "GLV-1", kind: "engine", codes: ["GLV-1"] },
    { id: "MA", label: "MA", kind: "engine", codes: ["MA"] },
    { id: "MA2", label: "MA2", kind: "engine", codes: ["MA2"] },
    { id: "MB", label: "MB", kind: "engine", codes: ["MB"] },
    { id: "FB", label: "FB", kind: "engine", codes: ["FB"] },
    { id: "FC", label: "FC", kind: "engine", codes: ["FC"] },
    { id: "FD", label: "FD", kind: "engine", codes: ["FD"] },
    { id: "DH-1", label: "DH-1", kind: "engine", codes: ["DH-1"] },
    { id: "DH-2", label: "DH-2", kind: "engine", codes: ["DH-2"] },
    { id: "DL-1", label: "DL-1", kind: "engine", codes: ["DL-1"] },
    { id: "M315-1A", label: "M315-1A", kind: "gear", group: "АКПП", codes: ["M315-1A", "M315-1A-LV"] },
  ],
  API: [
    { id: "TA", label: "TA", kind: "engine", codes: ["TA"] },
    { id: "TB", label: "TB", kind: "engine", codes: ["TB"] },
    { id: "TC", label: "TC", kind: "engine", codes: ["TC"] },
    { id: "CC", label: "CC", kind: "engine", codes: ["CC"] },
    { id: "CD", label: "CD", kind: "engine", codes: ["CD"] },
    { id: "SG", label: "SG", kind: "engine", codes: ["SG"] },
    { id: "SH", label: "SH", kind: "engine", codes: ["SH"] },
    { id: "SJ", label: "SJ", kind: "engine", codes: ["SJ"] },
    { id: "SL", label: "SL", kind: "engine", codes: ["SL"] },
    { id: "SM", label: "SM", kind: "engine", codes: ["SM"] },
    { id: "SN", label: "SN", kind: "engine", codes: ["SN"] },
    { id: "SN-PLUS", label: "SN-PLUS", kind: "engine", codes: ["SN-PLUS"] },
    { id: "SP", label: "SP", kind: "engine", codes: ["SP"] },
    { id: "CF", label: "CF", kind: "engine", codes: ["CF"] },
    { id: "CF-4", label: "CF-4", kind: "engine", codes: ["CF-4"] },
    { id: "CG-4", label: "CG-4", kind: "engine", codes: ["CG-4"] },
    { id: "CH-4", label: "CH-4", kind: "engine", codes: ["CH-4"] },
    { id: "CI-4", label: "CI-4", kind: "engine", codes: ["CI-4"] },
    { id: "CJ-4", label: "CJ-4", kind: "engine", codes: ["CJ-4"] },
    { id: "CK-4", label: "CK-4", kind: "engine", codes: ["CK-4"] },
    { id: "FA-4", label: "FA-4", kind: "engine", codes: ["FA-4"] },
    { id: "GL-4", label: "GL-4", kind: "gear", group: "МКПП", codes: ["GL-4"] },
    { id: "MT-1", label: "MT-1", kind: "gear", group: "МКПП", codes: ["MT-1"] },
    { id: "GL-5", label: "GL-5", kind: "gear", group: "Мости", codes: ["GL-5"] },
  ],
  ACEA: [
    { id: "A1/B1", label: "A1/B1", kind: "engine", codes: ["A1/B1", "A1", "B1"] },
    { id: "A3/B3", label: "A3/B3", kind: "engine", codes: ["A3/B3"] },
    { id: "A3/B4", label: "A3/B4", kind: "engine", codes: ["A3/B4", "A3"] },
    { id: "A5/B5", label: "A5/B5", kind: "engine", codes: ["A5/B5", "A5", "B5"] },
    { id: "A7/B7", label: "A7/B7", kind: "engine", codes: ["A7/B7"] },
    { id: "B4", label: "B4", kind: "engine", codes: ["B4"] },
    { id: "C1", label: "C1", kind: "engine", codes: ["C1"] },
    { id: "C2", label: "C2", kind: "engine", codes: ["C2"] },
    { id: "C3", label: "C3", kind: "engine", codes: ["C3"] },
    { id: "C4", label: "C4", kind: "engine", codes: ["C4"] },
    { id: "C5", label: "C5", kind: "engine", codes: ["C5"] },
    { id: "C6", label: "C6", kind: "engine", codes: ["C6"] },
    { id: "E4", label: "E4", kind: "engine", codes: ["E4"] },
    { id: "E6", label: "E6", kind: "engine", codes: ["E6"] },
    { id: "E7", label: "E7", kind: "engine", codes: ["E7"] },
    { id: "E9", label: "E9", kind: "engine", codes: ["E9"] },
    { id: "E11", label: "E11", kind: "engine", codes: ["E11"] },
  ],
  ILSAC: [
    { id: "GF-4", label: "GF-4", kind: "engine", codes: ["GF-4"] },
    { id: "GF-5", label: "GF-5", kind: "engine", codes: ["GF-5"] },
    { id: "GF-6", label: "GF-6", kind: "engine", codes: ["GF-6"] },
    { id: "GF-6A", label: "GF-6A", kind: "engine", codes: ["GF-6A"] },
    { id: "GF-6B", label: "GF-6B", kind: "engine", codes: ["GF-6B"] },
  ],
  RENAULT: [
    { id: "RN0700", label: "RN0700", kind: "engine", codes: ["RN0700"] },
    { id: "RN0710", label: "RN0710", kind: "engine", codes: ["RN0710"] },
    { id: "RN0720", label: "RN0720", kind: "engine", codes: ["RN0720"] },
    { id: "RN17", label: "RN17", kind: "engine", codes: ["RN17"] },
    { id: "RN17FE", label: "RN17FE", kind: "engine", codes: ["RN17FE"] },
    { id: "RLD-2", label: "RLD-2", kind: "engine", codes: ["RLD-2"] },
    { id: "RLD-3", label: "RLD-3", kind: "engine", codes: ["RLD-3"] },
    { id: "RLD-4", label: "RLD-4", kind: "engine", codes: ["RLD-4"] },
    { id: "CVT-CK", label: "CVT-CK", kind: "gear", group: "CVT", codes: ["CVT-CK"] },
    { id: "CVT-DK", label: "CVT-DK", kind: "gear", group: "CVT", codes: ["CVT-DK"] },
    { id: "CVT-FK", label: "CVT-FK", kind: "gear", group: "CVT", codes: ["CVT-FK"] },
    { id: "DW5", label: "DW5", kind: "gear", group: "АКПП", codes: ["DW5"] },
  ],
  GM: [
    { id: "DEXOS1", label: "DEXOS1", kind: "engine", codes: ["DEXOS1"] },
    { id: "DEXOS1-GEN2", label: "DEXOS1-GEN2", kind: "engine", codes: ["DEXOS1-GEN2"] },
    { id: "DEXOS2", label: "DEXOS2", kind: "engine", codes: ["DEXOS2"] },
    { id: "DEXOS3", label: "DEXOS3", kind: "engine", codes: ["DEXOS3"] },
    { id: "DEXOS4", label: "DEXOS4", kind: "engine", codes: ["DEXOS4"] },
    { id: "DEXOS-D", label: "DEXOS-D", kind: "engine", codes: ["DEXOS-D"] },
    { id: "DEXRON-IID", label: "DEXRON IID", kind: "gear", group: "АКПП", codes: ["DEXRON-IID"], aliases: ["DEXRONII", "DEXRON-II", "DEXRON2"] },
    { id: "DEXRON-III", label: "DEXRON III", kind: "gear", group: "АКПП", codes: ["DEXRON-III", "DEXRON-IIIH"], aliases: ["DEXRONIII", "DEXRON3"] },
    { id: "DEXRON-VI", label: "DEXRON VI", kind: "gear", group: "АКПП", codes: ["DEXRON-VI"], aliases: ["DEXRONVI", "DEXRON6"] },
    { id: "DEXRON-ULV", label: "DEXRON ULV", kind: "gear", group: "АКПП", codes: ["DEXRON-ULV"] },
    { id: "DEX-CVT", label: "DEX-CVT", kind: "gear", group: "CVT", codes: ["DEX-CVT"] },
  ],
  MAN: [
    { id: "M3275", label: "M3275", kind: "engine", codes: ["M3275"] },
    { id: "M3277", label: "M3277", kind: "engine", codes: ["M3277"] },
    { id: "M3477", label: "M3477", kind: "engine", codes: ["M3477", "3477"] },
    { id: "M3677", label: "M3677", kind: "engine", codes: ["M3677", "3677"] },
    { id: "M3775", label: "M3775", kind: "engine", codes: ["M3775"] },
    { id: "339", label: "339", kind: "gear", group: "АКПП", codes: ["339"] },
    { id: "M3289", label: "M3289", kind: "gear", group: "Руль", codes: ["M3289"] },
    { id: "341", label: "341", kind: "gear", group: "МКПП", codes: ["341"] },
    { id: "342", label: "342", kind: "gear", group: "Мости", codes: ["342"] },
    { id: "324", label: "324", kind: "coolant", group: "Антифриз", codes: ["324"] },
  ],
  CHRYSLER: [
    { id: "MS-6395", label: "MS-6395", kind: "engine", codes: ["MS-6395"] },
    { id: "ATF+4", label: "ATF+4", kind: "gear", group: "АКПП", codes: ["ATF+4"], aliases: ["ATFPLUS4"] },
    { id: "MS-9602", label: "MS-9602", kind: "gear", group: "АКПП", codes: ["MS-9602"] },
  ],
  PSA: [
    { id: "B71-2312", label: "B71 2312", kind: "engine", codes: ["B71-2312"] },
    { id: "B71-2340", label: "B71 2340", kind: "gear", group: "АКПП", codes: ["B71-2340"] },
    { id: "S71-2710", label: "S71 2710", kind: "gear", group: "Руль", codes: ["S71-2710"] },
    { id: "9734-S2", label: "9734 S2", kind: "gear", group: "DSG", codes: ["9734-S2"] },
  ],
  VOLVO: [
    { id: "VDS-3", label: "VDS-3", kind: "engine", codes: ["VDS-3"] },
    { id: "VDS-4.5", label: "VDS-4.5", kind: "engine", codes: ["VDS-4.5"] },
    { id: "VDS-5", label: "VDS-5", kind: "engine", codes: ["VDS-5"] },
  ],
  TOYOTA: [
    { id: "ATF-WS", label: "ATF WS", kind: "gear", group: "АКПП", codes: ["ATF-WS"], aliases: ["ATFWS", "WS"] },
    { id: "ATF-T-IV", label: "ATF T-IV", kind: "gear", group: "АКПП", codes: ["ATF-T-IV"], aliases: ["ATFTIV", "TIV", "T-IV"] },
    { id: "CVT-FE", label: "CVT FE", kind: "gear", group: "CVT", codes: ["CVT-FE"], aliases: ["CVTFE"] },
  ],
  HYUNDAI: [
    { id: "ATF-SP-III", label: "SP-III", kind: "gear", group: "АКПП", codes: ["ATF-SP-III"], aliases: ["SPIII", "SP-III"] },
    { id: "ATF-SP-IV", label: "SP-IV", kind: "gear", group: "АКПП", codes: ["ATF-SP-IV"], aliases: ["SPIV", "SP-IV"] },
    { id: "SP-CVT1", label: "SP-CVT1", kind: "gear", group: "CVT", codes: ["SP-CVT1"] },
    { id: "PSF-3", label: "PSF-3", kind: "gear", group: "Руль", codes: ["PSF-3"] },
  ],
  NISSAN: [
    { id: "NS-1", label: "NS-1", kind: "gear", group: "CVT", codes: ["NS-1"] },
    { id: "NS-2", label: "NS-2", kind: "gear", group: "CVT", codes: ["NS-2"] },
    { id: "NS-3", label: "NS-3", kind: "gear", group: "CVT", codes: ["NS-3"] },
    { id: "MATIC-C", label: "Matic C", kind: "gear", group: "АКПП", codes: ["MATIC-C"] },
    { id: "MATIC-D", label: "Matic D", kind: "gear", group: "АКПП", codes: ["MATIC-D"] },
    { id: "MATIC-J", label: "Matic J", kind: "gear", group: "АКПП", codes: ["MATIC-J"] },
    { id: "MATIC-S", label: "Matic S", kind: "gear", group: "АКПП", codes: ["MATIC-S"] },
    { id: "MATIC-P", label: "Matic P", kind: "gear", group: "АКПП", codes: ["MATIC-P"] },
  ],
  HONDA: [
    { id: "ATF-DW-1", label: "ATF DW-1", kind: "gear", group: "АКПП", codes: ["ATF-DW-1"], aliases: ["DW1", "DW-1"] },
    { id: "ATF-Z1", label: "ATF Z1", kind: "gear", group: "АКПП", codes: ["ATF-Z1"], aliases: ["Z1"] },
    { id: "HCF-2", label: "HCF-2", kind: "gear", group: "CVT", codes: ["HCF-2"] },
  ],
  AISIN: [
    { id: "AW-1", label: "AW-1", kind: "gear", group: "АКПП", codes: ["AW-1"] },
    { id: "AW-2", label: "AW-2", kind: "gear", group: "АКПП", codes: ["AW-2"] },
  ],
  ALLISON: [
    { id: "C-4", label: "C-4", kind: "gear", group: "АКПП", codes: ["C-4"], aliases: ["C4"] },
    { id: "TES-389", label: "TES-389", kind: "gear", group: "АКПП", codes: ["TES-389"] },
  ],
  VOITH: [
    { id: "H55.6335", label: "H55.6335", kind: "gear", group: "АКПП", codes: ["H55.6335"] },
    { id: "H55.6336", label: "H55.6336", kind: "gear", group: "АКПП", codes: ["H55.6336"] },
  ],
  ASTM: [
    { id: "D3306", label: "D3306", kind: "coolant", group: "Антифриз", codes: ["D3306"] },
    { id: "D4985", label: "D4985", kind: "coolant", group: "Антифриз", codes: ["D4985"] },
    { id: "D2570", label: "D2570", kind: "coolant", group: "Антифриз", codes: ["D2570"] },
  ],
  BS: [
    { id: "6580", label: "6580", kind: "coolant", group: "Антифриз", codes: ["6580"] },
  ],
  NLGI: [
    { id: "00/000", label: "00/000", kind: "grease", group: "Інше", codes: ["00/000"] },
    { id: "2", label: "2", kind: "grease", group: "Інше", codes: ["2"] },
    { id: "3", label: "3", kind: "grease", group: "Інше", codes: ["3"] },
    { id: "3/2", label: "3/2", kind: "grease", group: "Інше", codes: ["3/2"] },
  ],
  DOT: [
    { id: "3", label: "3", kind: "hydraulic", group: "Гальма", codes: ["3"] },
    { id: "4", label: "4", kind: "hydraulic", group: "Гальма", codes: ["4"] },
    { id: "4-LV", label: "4-LV", kind: "hydraulic", group: "Гальма", codes: ["4-LV"] },
    { id: "5", label: "5", kind: "hydraulic", group: "Гальма", codes: ["5"] },
    { id: "5.1", label: "5.1", kind: "hydraulic", group: "Гальма", codes: ["5.1"] },
  ],
  ISO: [
    { id: "4925", label: "4925", kind: "hydraulic", group: "Гальма", codes: ["4925"] },
    { id: "7308", label: "7308", kind: "hydraulic", group: "Гідравліка", codes: ["7308"] },
    { id: "32", label: "32", kind: "hydraulic", group: "Гідравліка", codes: ["32"] },
    { id: "46", label: "46", kind: "hydraulic", group: "Гідравліка", codes: ["46"] },
    { id: "12925-1", label: "12925-1", kind: "industrial", group: "Інше", codes: ["12925-1"] },
    { id: "6743-4", label: "6743-4", kind: "industrial", group: "Інше", codes: ["6743-4"] },
    { id: "22241", label: "22241", kind: "other", group: "Інше", title: "AdBlue", codes: ["22241"] },
  ],
  SAE: [
    { id: "J1703", label: "J1703", kind: "hydraulic", group: "Гальма", codes: ["J1703"] },
    { id: "J1704", label: "J1704", kind: "hydraulic", group: "Гальма", codes: ["J1704"] },
    { id: "J2360", label: "J2360", kind: "gear", group: "Мости", codes: ["J2360"] },
  ],
};

const BRAND_ORDER = [
  "VW", "MB", "BMW", "PORSCHE", "FORD", "GM", "RENAULT",
  "ZF", "MAN", "VOLVO", "CHRYSLER", "PSA",
  "TOYOTA", "HYUNDAI", "NISSAN", "HONDA", "AISIN", "ALLISON", "VOITH",
  "ACEA", "API", "ILSAC", "JASO",
  "DOT", "ISO", "SAE", "ASTM", "BS", "NLGI",
];

const GROUP_ORDER = ["Антифриз", "МКПП", "Мости", "DSG", "АКПП", "CVT", "Роздатка", "Haldex", "Гальма", "Руль", "Гідравліка", "Інше"];

const CATEGORY_KIND = {
  "Оливи моторні": "engine",
  "Оливи трансмісійні": "gear",
  "Гальмівні та гідравлічні рідини": "hydraulic",
  "Охолоджуючі рідини": "coolant",
  "Пластичні мастила": "grease",
  "Індустріальні оливи": "industrial",
  "AdBlue": "other",
};

/** Назви категорій з бази (meta/categories) → ключ профілю. Регістр і нерозривні пробіли не важать. */
const CATEGORY_ALIASES = {
  "оливи моторні": "Оливи моторні",
  "моторні оливи": "Оливи моторні",
  "моторна олива": "Оливи моторні",
  "вантажні дизельні оливи": "Оливи моторні",
  "мото": "Оливи моторні",
  "оливи трансмісійні": "Оливи трансмісійні",
  "трансмісійні оливи": "Оливи трансмісійні",
  "трансмісійна олива": "Оливи трансмісійні",
  "гальмівні та гідравлічні рідини": "Гальмівні та гідравлічні рідини",
  "гальмівна рідина": "Гальмівні та гідравлічні рідини",
  "охолоджуючі рідини": "Охолоджуючі рідини",
  "охолоджуюча рідина": "Охолоджуючі рідини",
  "пластичні мастила": "Пластичні мастила",
  "пластичне мастило": "Пластичні мастила",
  "індустріальні оливи": "Індустріальні оливи",
  "індустріальна олива": "Індустріальні оливи",
  "adblue": "AdBlue",
};

function profileCategory(category) {
  const key = String(category || "").replace(/[\s\u00A0]+/g, " ").trim().toLowerCase();
  return CATEGORY_ALIASES[key] || "";
}

const PREFIXES = ["MBAPPROVAL", "MERCEDESBENZ", "MERCEDES", "PORSCHE", "FORD", "TEML", "BMW", "WSS", "MB", "ZF", "DEXRON", "ATF"];

function compactSpec(value) {
  return String(value || "")
    .toUpperCase()
    .replace(/\+/g, "PLUS")
    .replace(/[^A-Z0-9]/g, "");
}

function tagsOf(choice, system) {
  return choice.codes.map((code) => `${system}:${String(code).toUpperCase()}`);
}

const aliasToTags = new Map();

function addAlias(raw, tags) {
  const key = compactSpec(raw);
  if (key.length < 3) return;
  const list = aliasToTags.get(key) || [];
  tags.forEach((tag) => {
    const norm = String(tag).toUpperCase();
    if (!list.includes(norm)) list.push(norm);
  });
  aliasToTags.set(key, list);
}

Object.entries(CHOICES).forEach(([system, choices]) => {
  choices.forEach((choice) => {
    const tags = tagsOf(choice, system);
    addAlias(choice.id, tags);
    addAlias(choice.label, tags);
    choice.codes.forEach((code) => addAlias(code, tags));
    (choice.aliases || []).forEach((alias) => addAlias(alias, tags));
  });
});

[
  ["81229400272", ["VW:G055540", "VW:G052162"]],
  ["81229400275", ["VW:G055540", "VW:G052162"]],
  ["81229407738", ["VW:G055540", "VW:G052162"]],
  ["83220403248", ["VW:G055540", "VW:G052162"]],
  ["83229407858", ["VW:G055540", "VW:G052162"]],
  ["83229407859", ["VW:G055540", "VW:G052162"]],
].forEach(([alias, tags]) => addAlias(alias, tags));

function lookup(key, seen = new Set()) {
  if (!key || seen.has(key)) return null;
  seen.add(key);
  if (aliasToTags.has(key)) return aliasToTags.get(key);
  for (const prefix of PREFIXES) {
    if (key.startsWith(prefix) && key.length > prefix.length + 2) {
      const hit = lookup(key.slice(prefix.length), seen);
      if (hit) return hit;
    }
  }
  const suffix = key.match(/^(.*)(A1|A2|B2)$/);
  if (suffix && aliasToTags.has(suffix[1])) return aliasToTags.get(suffix[1]);
  return null;
}

function queryKeys(query) {
  const raw = String(query || "").toUpperCase();
  const parts = raw.split(/[\s,/]+/).filter(Boolean);
  const keys = [];
  const push = (value) => {
    const key = compactSpec(value);
    if (key.length >= 3 && !keys.includes(key)) keys.push(key);
  };
  push(raw);
  parts.forEach(push);
  for (let start = 0; start < parts.length; start += 1) {
    let joined = "";
    for (let index = start; index < parts.length && index < start + 6; index += 1) {
      joined += parts[index];
      push(joined);
    }
  }
  return keys;
}

function matchingKeys(query) {
  return queryKeys(query).filter((key) => lookup(key));
}

function toleranceTagsForQuery(query) {
  const tags = new Set();
  queryKeys(query).forEach((key) => {
    (lookup(key) || []).forEach((tag) => tags.add(tag));
  });
  return [...tags];
}

function canonicalFromAlias(system, raw) {
  const systemId = String(system || "").toUpperCase();
  const compact = compactSpec(raw);
  const tags = (lookup(compact) || []).filter((tag) => tag.startsWith(`${systemId}:`));
  const exact = tags.find((tag) => compactSpec(tag.slice(systemId.length + 1)) === compact);
  if (exact) return exact.slice(systemId.length + 1);
  if (tags.length === 1) return tags[0].slice(systemId.length + 1);
  return null;
}

function choicesFor(system) {
  return CHOICES[system] || null;
}

function codesBySystem() {
  const out = {};
  Object.entries(CHOICES).forEach(([system, choices]) => {
    out[system] = orderedCodes(system);
  });
  return out;
}

function orderedCodes(system) {
  const ordered = [];
  (CHOICES[system] || []).forEach((choice) => {
    choice.codes.forEach((code) => {
      const upper = String(code).toUpperCase();
      if (!ordered.includes(upper)) ordered.push(upper);
    });
  });
  return ordered;
}

function brandRank(id) {
  const index = BRAND_ORDER.indexOf(id);
  return index < 0 ? BRAND_ORDER.length : index;
}

function sortChoices(choices) {
  return choices
    .map((choice, index) => ({ choice, index }))
    .sort((left, right) => {
      const leftRank = GROUP_ORDER.indexOf(left.choice.group || "");
      const rightRank = GROUP_ORDER.indexOf(right.choice.group || "");
      return (leftRank < 0 ? -1 : leftRank) - (rightRank < 0 ? -1 : rightRank) || left.index - right.index;
    })
    .map((item) => item.choice);
}

function categoryKind(category) {
  return CATEGORY_KIND[profileCategory(category)] || "";
}

module.exports.CHOICES = CHOICES;
module.exports.BRAND_ORDER = BRAND_ORDER;
module.exports.GROUP_ORDER = GROUP_ORDER;
module.exports.CATEGORY_KIND = CATEGORY_KIND;
module.exports.orderedCodes = orderedCodes;
module.exports.brandRank = brandRank;
module.exports.sortChoices = sortChoices;
module.exports.choicesFor = choicesFor;
module.exports.codesBySystem = codesBySystem;
module.exports.categoryKind = categoryKind;
module.exports.profileCategory = profileCategory;
module.exports.toleranceTagsForQuery = toleranceTagsForQuery;
module.exports.matchingKeys = matchingKeys;
module.exports.canonicalFromAlias = canonicalFromAlias;
module.exports.compactSpec = compactSpec;
