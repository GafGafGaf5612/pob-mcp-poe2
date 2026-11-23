// +1 curse: Doedre's Damning in Ring 2 and a self-cast curse in a free Boots socket, next to Sniper's Mark.
//   node curse_probe.mjs <build.xml>
import fs from "node:fs";
import path from "node:path";
import { connect } from "../lib/pobmcp.mjs";
import { num } from "../lib/gemlab.mjs";
import { bn } from "../lib/paths.mjs";
import { POB_SRC } from "../lib/pobsrc.mjs";
const B = bn(process.argv[2]);
const SRC = POB_SRC;
const raw = fs.readFileSync(path.join(SRC, "Data/Uniques/ring.lua"), "utf8");
const dd = "Rarity: UNIQUE\n" + [...raw.matchAll(/\[\[([\s\S]*?)\]\]/g)].map((m) => m[1].trim()).find((t) => t.startsWith("Doedre's Damning"));
const pob = await connect();
const st = async () => { const a = await pob.call("lua_get_stats", { category: "all" }); return { dps: num(a, "CombinedDPS"), ehp: num(a, "TotalEHP") }; };
await pob.call("lua_load_build", { build_name: B });
const base = await st();
console.log(`base ${(base.dps / 1e6).toFixed(3)}M`);
for (const c of ["Despair", "Elemental Weakness", "Vulnerability", "Conductivity", "Frostbite", "Flammability", "Temporal Chains", "Punishment", "Enfeeble"]) {
  await pob.call("lua_load_build", { build_name: B });
  await pob.call("add_item", { item_text: dd, slot_name: "Ring 2" });
  const ringOnly = await st();
  await pob.call("create_socket_group", { label: c, slot: "Boots", enabled: true });
  const s0 = await pob.call("get_skill_setup", { main_only: false });
  const g = [...s0.matchAll(/\*\*Group (\d+)/g)].length;
  await pob.call("add_gem", { group_index: g, gem_name: c, level: 20, quality: 0 });
  await pob.call("set_main_skill", { group_index: "main" });
  const s = await st();
  console.log(`Doedre's Damning + ${c.padEnd(18)} DPS ${(s.dps / 1e6).toFixed(3)}M (x${(s.dps / base.dps).toFixed(2)}; ring alone x${(ringOnly.dps / base.dps).toFixed(2)})`);
}
pob.close(); process.exit(0);
