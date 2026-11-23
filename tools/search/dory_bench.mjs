// Lightning skills with The Annihilating Light, with and without Doryani's Prototype (body), empty tree, 3 typical supports.
import fs from "node:fs";
import { lab } from "../lib/gemlab.mjs";
import { bn } from "../lib/paths.mjs";
const B = bn(process.argv[2]);
const dory = fs.readFileSync("doryani_5l.txt", "utf8");
const kind = (s) => /Mine/.test(s) ? ["Minefield", "Trap and Mine Damage", "Lightning Penetration"] : /Trap/.test(s) ? ["Cluster Traps", "Trap and Mine Damage", "Lightning Penetration"] : ["Lightning Penetration", "Controlled Destruction", "Elemental Focus"];
const L = await lab();
const out = [];
for (const sk of JSON.parse(fs.readFileSync("light_spells.json", "utf8"))) {
  const row = { skill: sk };
  for (const withD of [false, true]) {
    await L.pob.call("lua_load_build", { build_name: B });
    if (withD) await L.pob.call("add_item", { item_text: dory, slot_name: "Body Armour" });
    if ((await L.setGroup(1, [sk, ...kind(sk)])) !== "ok" && (await L.setGroup(1, [sk])) !== "ok") continue;
    row[withD ? "dory" : "tabula"] = (await L.stats()).combined || 0;
  }
  out.push(row);
  console.log(`${sk.padEnd(36)} Tabula ${((row.tabula || 0) / 1e3).toFixed(1)}k  Doryani ${((row.dory || 0) / 1e3).toFixed(1)}k  x${((row.dory || 0) / (row.tabula || 1)).toFixed(2)}`);
}
fs.writeFileSync("dory_bench.json", JSON.stringify(out, null, 1));
L.pob.close(); process.exit(0);
