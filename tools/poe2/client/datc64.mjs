// Read PoE2 `.datc64` tables without writing into the game install.
//
// Layout: u32 rowCount, rowCount fixed rows, an 8-byte 0xbb marker, then the
// variable section. Strings and array payloads are offsets relative to the
// marker. Column order and types come from the vendored schema subset
// (schema.mjs); row length is derived from the file and must equal the layout.
//
// `enumrow` columns decode to the raw client index. The schema's enumeration
// names are for the shared PoE1/PoE2 list and may drift between patches, so
// they are not baked into the data; use `enumName()` from schema.mjs if you
// accept that risk.
import { columnSize } from "./schema.mjs";

const MEM32_NULL = 0xfefefefe;
const VDATA_MAGIC_BUFFER = Buffer.from([0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb]);
const STRING_TERMINATOR = 0;

function fail(name, message) {
  throw new Error(`${name}: ${message}`);
}

/** Split a .datc64 file at its variable-data marker. */
export function readDat(buffer, { name = "datc64", expectedRowLength } = {}) {
  if (buffer.length < 12) fail(name, "file is too small");
  const rowCount = buffer.readUInt32LE(0);
  if (rowCount === 0) fail(name, "row count is 0");

  const hits = [];
  for (let at = buffer.indexOf(VDATA_MAGIC_BUFFER, 4); at !== -1; at = buffer.indexOf(VDATA_MAGIC_BUFFER, at + 1)) {
    if ((at - 4) % rowCount === 0) hits.push(at);
  }
  if (hits.length === 0) fail(name, "variable-data marker not found");
  if (hits.length > 1) fail(name, `variable-data marker is ambiguous at ${hits.join(", ")}`);
  const marker = hits[0];

  const rowLength = (marker - 4) / rowCount;
  if (!Number.isInteger(rowLength) || rowLength <= 0) fail(name, `row length ${rowLength} is not an integer`);
  if (expectedRowLength !== undefined && expectedRowLength !== rowLength) {
    fail(name, `row length ${rowLength} does not match layout ${expectedRowLength}`);
  }

  return {
    name,
    buffer,
    rowCount,
    rowLength,
    variableOffset: marker,
    variableLength: buffer.length - marker,
  };
}

function readString(dat, offset, where) {
  if (offset === MEM32_NULL) return null;
  if (offset < 8 || offset >= dat.variableLength) fail(dat.name, `${where}: string offset ${offset} outside variable section`);
  const start = dat.variableOffset + offset;
  let end = start;
  while (end + 1 < dat.buffer.length && dat.buffer.readUInt16LE(end) !== STRING_TERMINATOR) end += 2;
  if (end + 1 >= dat.buffer.length) fail(dat.name, `${where}: unterminated string at ${offset}`);
  return dat.buffer.subarray(start, end).toString("utf16le");
}

function readScalar(dat, type, at, where) {
  switch (type) {
    case "bool": {
      const value = dat.buffer.readUInt8(at);
      if (value > 1) fail(dat.name, `${where}: bool value ${value}`);
      return value === 1;
    }
    case "i16":
      return dat.buffer.readInt16LE(at);
    case "u16":
      return dat.buffer.readUInt16LE(at);
    case "i32":
      return dat.buffer.readInt32LE(at);
    case "u32":
      return dat.buffer.readUInt32LE(at);
    case "f32":
      return dat.buffer.readFloatLE(at);
    case "string":
      return readString(dat, dat.buffer.readUInt32LE(at), where);
    default:
      return fail(dat.name, `${where}: unsupported scalar ${type}`);
  }
}

function readKey(dat, at, where) {
  const index = dat.buffer.readUInt32LE(at);
  if (index === MEM32_NULL) return null;
  if (index >= 0x7fffffff) fail(dat.name, `${where}: key ${index} looks uninitialised`);
  return index;
}

function decodeElement(dat, column, at, where) {
  if (column.type === "bytes") return null;
  if (column.type === "row" || column.type === "foreignrow" || column.type === "enumrow") {
    return readKey(dat, at, where);
  }
  return readScalar(dat, column.type, at, where);
}

function readArray(dat, column, len, variableOffset, where, warnings) {
  if (len > dat.rowCount * 1000) fail(dat.name, `${where}: array length ${len} is implausible`);
  if (len === 0) return [];
  if (column.type === "array") {
    if (variableOffset < 8 || variableOffset >= dat.variableLength) {
      fail(dat.name, `${where}: array at ${variableOffset} outside variable section`);
    }
    warnings.push(`${where}: ${len} element(s) of unknown type`);
    return Array.from({ length: len }, () => null);
  }
  const element = { ...column, array: false };
  const stride = columnSize(element);
  const end = variableOffset + len * stride;
  if (variableOffset < 8 || end > dat.variableLength) {
    fail(dat.name, `${where}: array ${len}x${stride} at ${variableOffset} outside variable section`);
  }
  const values = [];
  for (let i = 0; i < len; i++) {
    values.push(decodeElement(dat, element, dat.variableOffset + variableOffset + i * stride, `${where}[${i}]`));
  }
  return values;
}

/**
 * Decode every row of a table.
 * `layout` comes from tableLayout(); the returned rows keep raw client indices
 * for row/foreignrow/enumrow columns.
 */
export function decodeTable(dat, layout) {
  if (layout.rowLength !== dat.rowLength) {
    fail(dat.name, `layout ${layout.rowLength} bytes does not match file row ${dat.rowLength} bytes`);
  }
  const fixedEnd = dat.variableOffset;
  const warnings = [];
  const columns = layout.columns.map((column) => ({ name: column.name, values: [] }));
  const rows = [];

  for (let row = 0; row < dat.rowCount; row++) {
    const rowStart = 4 + row * dat.rowLength;
    const record = { _index: row };
    let offset = 0;
    for (let c = 0; c < layout.columns.length; c++) {
      const column = layout.columns[c];
      const at = rowStart + offset;
      const where = `${column.name}:row ${row}`;
      if (at + column.size > fixedEnd) fail(dat.name, `${where}: past fixed data`);
      let value;
      if (column.array) {
        const len = dat.buffer.readUInt32LE(at);
        const variableOffset = dat.buffer.readUInt32LE(at + 8);
        value = readArray(dat, column, len, variableOffset, where, warnings);
      } else if (column.interval) {
        const single = column.size / 2;
        value = [
          decodeElement(dat, { ...column, interval: false }, at, `${where}[0]`),
          decodeElement(dat, { ...column, interval: false }, at + single, `${where}[1]`),
        ];
      } else {
        value = decodeElement(dat, column, at, where);
      }
      const key = column.name || `_unnamed_${c}`;
      record[key] = value;
      columns[c].values.push(value);
      offset += column.size;
    }
    rows.push(record);
  }

  return { columns, rows, warnings };
}

export { MEM32_NULL };
