// Attribute check: replace every placeholder rare by the same item without attribute lines, then list unmet requirements.
//   node attr_check.mjs <build.xml> [saveAs.xml]   (saveAs: keep the attribute-free placeholders)
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(process.argv[2]) });
const items = await pob.call("get_equipped_items", {});
for (const slot of ["Ring 1", "Ring 2", "Amulet"]) {
  const cur = items.split(`**${slot}**`)[1].split("\n\n")[0];
  const [nm, base] = cur.split("\n")[1].trim().replace(/ \(.*\)$/, "").split(", ");
  const mods = [...cur.matchAll(/^\s+- (.+)$/gm)].map((m) => m[1]).filter((l) => !/Intelligence|Dexterity|Strength/.test(l));
  await pob.call("add_item", { item_text: `Rarity: RARE\n${nm}\n${base}\n--------\n${mods.join("\n")}`, slot_name: slot });
}
const a = await pob.call("lua_get_stats", { category: "all" });
for (const k of ["Str", "Dex", "Int", "ReqStr", "ReqDex", "ReqInt"]) { const m = a.match(new RegExp(`\\n${k}: ([^\\n]+)`)); if (m) console.log(k, m[1]); }
if (process.argv[3]) console.log(await pob.call("lua_save_build", { build_name: bn(process.argv[3]), overwrite: true }));
const r = await pob.call("lua_simulate", { toggleFlask: 1 });
console.log(r.split("Attribute requirements")[1] || "no unmet requirements");
pob.close(); process.exit(0);
