// Machine sweep of EVERY unique in PoB's data for each slot of the build: one lua_simulate per item (current variant,
// PoB default rolls). Writes unique_sweep.json with DPS/EHP ratios; prices are checked later for the top of each slot.
//   node unique_sweep.mjs <build.xml> [slots=all]
import fs from "node:fs";
import path from "node:path";
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
import { parsePobNumber } from "../lib/format.mjs";
import { POB_SRC } from "../lib/pobsrc.mjs";
const [b, only] = process.argv.slice(2);
const SRC = POB_SRC;
const MAP = { wand: ["Weapon 1", "Weapon 2"], sword: ["Weapon 1"], axe: ["Weapon 1"], mace: ["Weapon 1"],
  claw: ["Weapon 1"], dagger: ["Weapon 1"], staff: ["Weapon 1"], bow: ["Weapon 1"], quiver: ["Weapon 2"],
  shield: ["Weapon 2"], amulet: ["Amulet"], ring: ["Ring 2"], belt: ["Belt"], gloves: ["Gloves"],
  boots: ["Boots"], body: ["Body Armour"], flask: ["Flask 4"], helmet: ["Helmet"] };
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(b) });
const out = [];
const val = (r, re) => { const m = r.match(re); return m ? parsePobNumber(m[2]) / parsePobNumber(m[1]) : 1; };
for (const [file, slots] of Object.entries(MAP)) {
  if (only && !only.split(",").includes(file)) continue;
  const raw = fs.readFileSync(path.join(SRC, "Data/Uniques", file + ".lua"), "utf8");
  const blocks = [...raw.matchAll(/\[\[([\s\S]*?)\]\]/g)].map((m) => m[1].trim()).filter((t) => t && !/^Variant: Pre|^Upgrade/.test(t));
  for (const blk of blocks) {
    const name = blk.split("\n")[0].trim();
    for (const slot of slots) {
      const r = await pob.call("lua_simulate", { itemText: "Rarity: UNIQUE\n" + blk, slotName: slot });
      if (/error|could not|failed/i.test(r.slice(0, 200))) { out.push({ file, slot, name, err: r.slice(0, 100) }); continue; }
      const dps = val(r, /Combined DPS: ([\d,.]+) → ([\d,.]+)/), ehp = val(r, /Effective HP: ([\d,.]+) → ([\d,.]+)/);
      const req = /needs \d+/.test((r.split("Attribute requirements not met")[1] || "").split("\n").filter((l) => !/already unmet/.test(l)).join("\n"));
      out.push({ file, slot, name, dps, ehp, score: Math.log(dps) + 0.5 * Math.log(ehp), req });
    }
  }
  fs.writeFileSync("unique_sweep.json", JSON.stringify(out, null, 1));
  const top = out.filter((x) => x.file === file && x.dps).sort((p, q) => q.score - p.score).slice(0, 8);
  console.log(`== ${file}: ${out.filter((x) => x.file === file).length} probes`);
  for (const x of top) console.log(`  ${x.slot.padEnd(10)} DPS x${x.dps.toFixed(2)} EHP x${x.ehp.toFixed(2)}${x.req ? " REQ" : ""}  ${x.name}`);
}
pob.close(); process.exit(0);
