// Stage-1 bench of elemental spells/traps/mines/brands with The Annihilating Light on an empty-tree skeleton:
// each skill + 3 typical supports of its kind. Writes elem_bench.json (sorted).   node elem_bench.mjs <build.xml>
import fs from "node:fs";
import { lab } from "../lib/gemlab.mjs";
import { bn } from "../lib/paths.mjs";
const B = bn(process.argv[2]);
const skills = [...JSON.parse(fs.readFileSync("elem_spells.json", "utf8")), "Icicle Mine", "Icicle Mine of Fanning", "Icicle Mine of Sabotage", "Pyroclast Mine", "Stormblast Mine"];
const kind = (s) => /Mine/.test(s) ? ["Minefield", "Trap and Mine Damage", "Elemental Focus"] : /Trap/.test(s) ? ["Cluster Traps", "Trap and Mine Damage", "Elemental Focus"] : ["Elemental Focus", "Controlled Destruction", "Concentrated Effect"];
const L = await lab();
const out = [];
for (const sk of skills) {
  await L.pob.call("lua_load_build", { build_name: B });
  const r = await L.setGroup(1, [sk, ...kind(sk)]);
  if (r !== "ok") { const r2 = await L.setGroup(1, [sk]); if (r2 !== "ok") continue; }
  const s = await L.stats();
  out.push({ skill: sk, combined: s.combined || 0, total: s.total || 0 });
}
out.sort((a, b) => b.combined - a.combined);
fs.writeFileSync("elem_bench.json", JSON.stringify(out, null, 1));
for (const x of out.slice(0, 25)) console.log(`${x.skill.padEnd(38)} ${(x.combined / 1e6).toFixed(3)}M`);
L.pob.close(); process.exit(0);
