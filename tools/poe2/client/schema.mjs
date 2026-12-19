// PoE2 dat-schema subset and byte layouts.
//
// The upstream release schema (schema.min.json, version 7) is the authority for
// column order and types. Its `ColumnType` maps to datc64 byte sizes the way
// `pathofexile-dat` v7 reads them:
//
//   bool 1, string 8, i16/u16 2, i32/u32/f32 4, enumrow 4,
//   row (self reference) 8, foreignrow 16, array 16 (header),
//   @interval doubles the field (PoE2 Mods stores min/max pairs).
//
// Only the 11 tables of the curated snapshot are vendored, plus two derived
// map-difficulty tables the upstream schema lacks (see derived-tables.mjs).
import fs from "node:fs";
import { fileURLToPath } from "node:url";
import { DERIVED_TABLES } from "./derived-tables.mjs";

export const SCHEMA_FORMAT = "pob-mcp-schema-subset/1";
export const SCHEMA_FILE = fileURLToPath(
  new URL("../../data/poe2-client/schema/schema-poe2.json", import.meta.url),
);

const SCALAR_SIZE = {
  bool: 1,
  string: 8,
  i16: 2,
  u16: 2,
  i32: 4,
  u32: 4,
  f32: 4,
  enumrow: 4,
  row: 8,
  foreignrow: 16,
};

/** Byte size of one column slot in a datc64 row. */
export function columnSize(column) {
  if (column.type === "bytes") {
    if (!Number.isInteger(column.size) || column.size <= 0) {
      throw new Error(`bytes column ${column.name ?? "(unnamed)"} needs a positive integer size`);
    }
    return column.size * (column.interval ? 2 : 1);
  }
  const size = column.array ? 16 : SCALAR_SIZE[column.type];
  if (size === undefined) throw new Error(`unknown column type: ${column.type}`);
  return column.interval ? size * 2 : size;
}

/** Layout for one table: every column gets its byte size, plus the row length. */
export function tableLayout(table) {
  const columns = table.columns.map((column) => ({
    name: column.name,
    type: column.type,
    array: column.array === true,
    interval: column.interval === true,
    references: column.references ?? null,
    size: columnSize(column),
  }));
  return {
    name: table.name,
    origin: table.origin ?? "upstream",
    columns,
    rowLength: columns.reduce((sum, column) => sum + column.size, 0),
  };
}

/** Read the vendored schema subset. */
export function loadSchema({ file = SCHEMA_FILE } = {}) {
  if (!fs.existsSync(file)) {
    throw new Error(`schema not found: ${file} — run: node scripts/generate-client-schema.mjs`);
  }
  const schema = JSON.parse(fs.readFileSync(file, "utf8"));
  if (schema?.metadata?.format !== SCHEMA_FORMAT) {
    throw new Error(`schema format ${schema?.metadata?.format} is not ${SCHEMA_FORMAT}`);
  }
  if (!Array.isArray(schema.tables) || schema.tables.length !== 13) {
    throw new Error(`schema has ${schema.tables?.length} tables, expected 13`);
  }
  return schema;
}

/** Names the 13 vendored tables must have, in snapshot order. */
export const TABLE_NAMES = [
  "BaseItemTypes",
  "Mods",
  "Stats",
  "Tags",
  "WorldAreas",
  "MonsterResistances",
  "MonsterTypes",
  "MonsterVarieties",
  "DefaultMonsterStats",
  "MonsterMapDifficulty",
  "MonsterMapBossDifficulty",
  "SkillGems",
  "SupportGems",
];

/** Enumerations referenced by enumrow columns of the vendored tables. */
export function referencedEnumerations(tables) {
  const names = new Set();
  for (const table of tables) {
    for (const column of table.columns) {
      if (column.type === "enumrow" && column.references?.table) names.add(column.references.table);
    }
  }
  return names;
}

/**
 * Optional name for a raw enum index. The upstream list is shared with PoE1 and
 * can drift between patches, so the decoded JSON keeps indices only.
 */
export function enumName(schema, enumerationName, index) {
  if (index === null || index === undefined) return null;
  const enumeration = schema.enumerations.find((entry) => entry.name === enumerationName);
  if (!enumeration) return null;
  return enumeration.enumerators[index - enumeration.indexing] ?? null;
}

export { DERIVED_TABLES };
