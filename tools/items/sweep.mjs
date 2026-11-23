// Leveling unique sweep: every unique in PoB's data that the character can wear at its level (max of the unique's
// "Requires Level" and its base's level), simulated in each slot of the loaded stage build.
//   node sweep.mjs <build.xml> <maxLevel> <file:slot[|slot],...> [out.json]
//   e.g. node sweep.mjs r-s1.xml 12 "wand:Weapon 1,helmet:Helmet,body:Body Armour"
// Score = ln DPS' / DPS + 0.5 ln EHP' / EHP. Two-handed weapons empty the offhand automatically in PoB.
import fs from "node:fs";
import path from "node:path";
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
import { POB_SRC } from "../lib/pobsrc.mjs";
const [b, maxStr, spec, outF] = process.argv.slice(2);
const MAX = Number(maxStr);
const SRC = POB_SRC;
const baseReq = {};
for (const f of fs.readdirSync(path.join(SRC, "Data/Bases"))) {
  const t = fs.readFileSync(path.join(SRC, "Data/Bases", f), "utf8");
  for (const m of t.matchAll(/itemBases\["([^"]+)"\] = \{([\s\S]*?)\n\}/g)) {
    const r = m[2].match(/req = \{([^}]*)\}/);
    const lv = r && r[1].match(/level = (\d+)/);
    baseReq[m[1]] = lv ? Number(lv[1]) : 1;
  }
}
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(b) });
const val = (r, re) => { const m = r.match(re); return m ? Number(m[2].replace(/,/g, "")) / Number(m[1].replace(/,/g, "")) : 1; };
const out = [];
for (const part of spec.split(",")) {
  const [file, slotStr] = part.split(":");
  const slots = slotStr.split("|");
  const raw = fs.readFileSync(path.join(SRC, "Data/Uniques", file + ".lua"), "utf8");
  const blocks = [...raw.matchAll(/\[\[([\s\S]*?)\]\]/g)].map((m) => m[1].trim()).filter((t) => t && !/^Upgrade/.test(t));
  for (const blk of blocks) {
    const lines = blk.split("\n").map((l) => l.trim());
    const name = lines[0];
    // base: first line after the name that is a known base (variant-prefixed bases take the last variant's base)
    let base = null;
    for (const l of lines.slice(1, 6)) { const c = l.replace(/^\{variant:[^}]*\}/, ""); if (baseReq[c] != null) base = c; }
    const rq = Math.max(Number((blk.match(/Requires Level (\d+)/) || [])[1] || 0), baseReq[base] ?? 0);
    if (rq > MAX) continue;
    for (const slot of slots) {
      const r = await pob.call("lua_simulate", { itemText: "Rarity: UNIQUE\n" + blk, slotName: slot });
      if (/error|could not|failed/i.test(r.slice(0, 200))) { out.push({ file, slot, name, err: r.slice(0, 100) }); continue; }
      const dps = val(r, /Combined DPS: ([\d,.]+) → ([\d,.]+)/), ehp = val(r, /Effective HP: ([\d,.]+) → ([\d,.]+)/);
      const req = /needs \d+/.test((r.split("Attribute requirements not met")[1] || "").split("\n").filter((l) => !/already unmet/.test(l)).join("\n"));
      out.push({ file, slot, name, base, rq, dps, ehp, score: Math.log(dps) + 0.5 * Math.log(ehp), req });
    }
  }
  const top = out.filter((x) => x.file === file && x.dps).sort((p, q) => q.score - p.score).slice(0, 12);
  console.log(`== ${file} (${out.filter((x) => x.file === file).length} probes, level <= ${MAX})`);
  for (const x of top) console.log(`  ${x.slot.padEnd(11)} DPS x${x.dps.toFixed(2)} EHP x${x.ehp.toFixed(2)} L${x.rq}${x.req ? " REQ" : ""}  ${x.name} (${x.base})`);
}
fs.writeFileSync(((outF || b.replace(/\.xml$/, "") + "_sweep.json")), JSON.stringify(out, null, 1));
pob.close(); process.exit(0);
