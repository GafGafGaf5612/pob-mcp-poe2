// How much resistance / life the two ring slots must supply: equip plain Iron Rings in both and read the deficits.
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const pob = await connect();
const num = (t, re) => { const m = t.match(re); return m ? Number(m[1].replace(/,/g, "")) : NaN; };
await pob.call("lua_load_build", { build_name: bn(process.argv[2] || "slayer-dsm-final3.xml") });
const blank = "Rarity: Normal\nIron Ring\n--------\nItem Level: 80";
for (const s of ["Ring 1", "Ring 2"]) await pob.call("add_item", { item_text: blank, slot_name: s });
const t = await pob.call("lua_get_stats", { category: "defense" });
console.log(["FireResist", "ColdResist", "LightningResist", "ChaosResist", "Life", "TotalEHP"].map((k) => `${k} ${num(t, new RegExp(`\\n${k}: ([-0-9.e+]+)`))}`).join(" | "));
for (const [k, add] of [["Cold", 10], ["Cold", 20], ["Cold", 30], ["Fire", 10]]) {
  await pob.call("add_item", { item_text: `Rarity: Magic\nIron Ring\n--------\nItem Level: 80\n--------\n+${add}% to ${k} Resistance`, slot_name: "Ring 1" });
  const u = await pob.call("lua_get_stats", { category: "defense" });
  console.log(`+${add}% ${k}: Fire ${num(u, /\nFireResist: ([-0-9.]+)/)} Cold ${num(u, /\nColdResist: ([-0-9.]+)/)}`);
}
pob.close(); process.exit(0);
