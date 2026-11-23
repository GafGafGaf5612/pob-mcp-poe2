// Regenerate tools/data/monster_dmg.json from PoB Data/Misc.lua (data.monsterDamageTable).
//
//   node tools/data/gen/monster_dmg.mjs <pobSrc> [out.json]
//
// PoB stores float32 noise (4.9899997711182); the shared table keeps two decimals (4.99).
// Verified 2026-11-22 against the committed monster_dmg.json: 100/100 values equal.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export function buildMonsterDamage(src) {
  const text = fs.readFileSync(path.join(src, "Data/Misc.lua"), "utf8");
  const m = text.match(/data\.monsterDamageTable\s*=\s*\{([\s\S]*?)\}/);
  if (!m) throw new Error("data.monsterDamageTable not found in PoB Data/Misc.lua");
  const values = m[1]
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number);
  if (values.length !== 100 || values.some((v) => !Number.isFinite(v))) {
    throw new Error(`unexpected monsterDamageTable: ${values.length} values`);
  }
  return values.map((v) => Math.round(v * 100) / 100);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [src, out] = process.argv.slice(2);
  if (!src) {
    console.error("usage: node tools/data/gen/monster_dmg.mjs <pobSrc> [out.json]");
    process.exit(2);
  }
  const text = JSON.stringify(buildMonsterDamage(path.resolve(src)));
  if (out) fs.writeFileSync(path.resolve(out), text);
  else process.stdout.write(text);
}
