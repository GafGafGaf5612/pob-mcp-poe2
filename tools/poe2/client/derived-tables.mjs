// Tables the upstream dat-schema does not describe, derived from the 0.1.1
// public dump and verified against the 0.5.5h client bytes:
//
//   node tools/poe2/client/... --check  -> rowLength must equal the file
//   probe3.mjs                          -> row 0 keys resolve to the 0.1.1 stat ids
//
// Column order is the 0.1.1 dump's order. Byte sizes follow schema.mjs:
// enumrow 4, self row 8, foreignrow 16, array 16 (+ element stride = type size).
export const DERIVED_TABLES = [
  {
    name: "MonsterMapDifficulty",
    validFor: 2,
    origin: "derived",
    derivation:
      "LocalIdentity/poe2-data 0.1.1 column names; 84-byte row verified against the 0.5.5h client and Stats ids",
    columns: [
      { name: "MapLevel", type: "i32", array: false, interval: false, references: null },
      { name: "Stat1Value", type: "i32", array: false, interval: false, references: null },
      { name: "Stat2Value", type: "i32", array: false, interval: false, references: null },
      { name: "StatsKey1", type: "foreignrow", array: false, interval: false, references: { table: "Stats" } },
      { name: "StatsKey2", type: "foreignrow", array: false, interval: false, references: { table: "Stats" } },
      { name: "StatsKey3", type: "foreignrow", array: false, interval: false, references: { table: "Stats" } },
      { name: "Stat3Value", type: "i32", array: false, interval: false, references: null },
      { name: "StatsKey4", type: "foreignrow", array: false, interval: false, references: { table: "Stats" } },
      { name: "Stat4Value", type: "i32", array: false, interval: false, references: null },
    ],
  },
  {
    name: "MonsterMapBossDifficulty",
    validFor: 2,
    origin: "derived",
    derivation:
      "LocalIdentity/poe2-data 0.1.1 column names; 104-byte row verified against the 0.5.5h client and Stats ids",
    columns: [
      { name: "MapLevel", type: "i32", array: false, interval: false, references: null },
      { name: "Stat1Value", type: "i32", array: false, interval: false, references: null },
      { name: "Stat2Value", type: "i32", array: false, interval: false, references: null },
      { name: "StatsKey1", type: "foreignrow", array: false, interval: false, references: { table: "Stats" } },
      { name: "StatsKey2", type: "foreignrow", array: false, interval: false, references: { table: "Stats" } },
      { name: "StatsKey3", type: "foreignrow", array: false, interval: false, references: { table: "Stats" } },
      { name: "Stat3Value", type: "i32", array: false, interval: false, references: null },
      { name: "StatsKey4", type: "foreignrow", array: false, interval: false, references: { table: "Stats" } },
      { name: "Stat4Value", type: "i32", array: false, interval: false, references: null },
      { name: "StatsKey5", type: "foreignrow", array: false, interval: false, references: { table: "Stats" } },
      { name: "Stat5Value", type: "i32", array: false, interval: false, references: null },
    ],
  },
];
