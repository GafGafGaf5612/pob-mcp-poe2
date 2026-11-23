// PoB formats stats with a thousands separator that depends on the Lua locale.
// In the Windows build it is a dot: 216.600 = 216,600; 1.535 = 1,535.
// Values below 100 keep a decimal dot with at most two decimals (13.37, 0.68),
// so a group of exactly three digits after a dot is a thousands separator.
export function parsePobNumber(value) {
  if (typeof value === "number") return value;
  if (value == null) return NaN;
  let t = String(value).trim().replace(/,/g, "");
  if (/^-?\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  return Number(t);
}

export const pobNumRe = "(-?[\\d.,]+)";
