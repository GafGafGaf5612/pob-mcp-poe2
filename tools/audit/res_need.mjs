// Resistance the listed slots must supply together: put a blank item of the same base in each, read the deficit to the cap.
//   node res_need.mjs <build.xml> <slot,slot,...>
import { connect } from "../lib/pobmcp.mjs";
import { num } from "../lib/gemlab.mjs";
import { bn } from "../lib/paths.mjs";
const [b, slots] = process.argv.slice(2);
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(b) });
const items = await pob.call("get_equipped_items", {});
for (const slot of slots.split(",")) {
  const base = items.split(`**${slot}**`)[1].split("\n")[1].match(/\(([^)]+)\)\s*$/)[1];
  await pob.call("add_item", { item_text: `Rarity: RARE\nBlank ${slot}\n${base}\n--------\n+1 to maximum Life`, slot_name: slot });
}
const a = await pob.call("lua_get_stats", { category: "all" });
for (const r of ["Fire", "Cold", "Lightning", "Chaos"]) { const v = num(a, r + "Resist"); console.log(`${r.padEnd(9)} ${v}%  -> slots ${slots} must give ${Math.max(0, (r === "Chaos" ? 0 : 75) - v)}%`); }
pob.close(); process.exit(0);
