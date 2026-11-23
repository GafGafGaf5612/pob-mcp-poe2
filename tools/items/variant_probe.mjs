// Every variant of a unique (by "Selected Variant: N") simulated in a slot.   node variant_probe.mjs <build.xml> <slot> <unique name> [file]
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
import { pobSrc } from "../lib/pobsrc.mjs";
const [b, slot, name, file = "belt"] = process.argv.slice(2);
const raw = fs.readFileSync(pobSrc("Data/Uniques", file + ".lua"), "utf8");
const blk = [...raw.matchAll(/\[\[([\s\S]*?)\]\]/g)].map((m) => m[1].trim()).find((t) => t.startsWith(name));
const vars = blk.split("\n").filter((l) => l.startsWith("Variant:")).map((l) => l.slice(9));
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(b) });
for (let i = 1; i <= vars.length; i++) {
  const t = "Rarity: UNIQUE\n" + blk.replace(/^Selected Variant: \d+$/m, "").replace(/^Selected Alt Variant: \d+$/m, "").replace(/^(Variant:.*)$/m, `Selected Variant: ${i}\n$1`);
  const r = await pob.call("lua_simulate", { itemText: t, slotName: slot });
  const v = (re) => { const m = r.match(re); return m ? Number(m[2].replace(/,/g, "")) / Number(m[1].replace(/,/g, "")) : 1; };
  console.log(`${String(i).padStart(2)} ${vars[i - 1].padEnd(36)} DPS x${v(/Combined DPS: ([\d,]+) → ([\d,]+)/).toFixed(3)} EHP x${v(/Effective HP: ([\d,.]+) → ([\d,.]+)/).toFixed(3)}`);
}
pob.close(); process.exit(0);
