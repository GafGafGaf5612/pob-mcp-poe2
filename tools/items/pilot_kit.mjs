// Pilot 5-div unique kit: real 4th-cheapest listings from pilot_prices.json, equipped for real in PoB.
//   node tools/items/pilot_kit.mjs '<spec.json>'   spec: {build, out, skill:{...}, prices}
// The kit is deliberately cheap (unique leveling gear) and stays well under 5 div; gems are priced separately.
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";

const PRICE_FILES = ["pilot_prices.json", path.join("builds", "2026-11-22_all-asc-all-skills", "pilot_prices.json")];
const RARE_FILES = ["rare_kit.json", path.join("builds", "2026-11-22_all-asc-all-skills", "rare_kit.json")];
function prices() {
  for (const f of PRICE_FILES) if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, "utf8"));
  throw new Error("pilot_prices.json not found");
}
function rareRows() {
  for (const f of RARE_FILES) if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f, "utf8"));
  return [];
}
const byLabel = (rows, label) => rows.find((r) => r.label === label && r.text4);

function weaponLabel(skill) {
  if (skill.isMinion) return "Queen's Decree";
  if (skill.isAttack) {
    if (skill.weaponTypes?.some((w) => /Bow/i.test(w))) return "Storm Cloud";
    if (skill.weaponTypes?.some((w) => /Mace|Sceptre/i.test(w))) return "Brightbeak";
    return "The Princess";
  }
  return "Lifesprig";
}

export async function pilotKit(pob, { build, out, skill }) {
  const rows = prices();
  const text = (label) => byLabel(rows, label)?.text4 || null;
  const kit = [];
  const addText = async (slot, t, div, label) => {
    if (!t) return;
    const r = await pob.call("add_item", { item_text: t, slot_name: slot });
    if (/error|could not|failed/i.test(r.slice(0, 200))) { console.log("kit fail", slot, label, r.slice(0, 160)); return; }
    kit.push({ slot, label, div: div || 0 });
  };
  const add = async (slot, label) => addText(slot, text(label), byLabel(rows, label)?.div4, label);
  await pob.call("lua_load_build", { build_name: bn(build) });
  const twoH = /Two Handed/i.test(skill.weaponType || "");
  const skipOffhand = twoH || /^(Bow|Staff)$/i.test(skill.weaponType || "");
  const dual = (skill.skill?.types || []).some((t) => /DualWield/.test(t));
  if (process.env.RARE === "1") {
    for (const r of rareRows()) {
      if (!r.text4) continue;
      if (r.slot === "Weapon 2" && (skipOffhand || dual)) continue;
      await addText(r.slot, r.text4, r.div4, r.name);
    }
    if (twoH) await add("Amulet", "Astramentis");
  } else {
    await add("Body Armour", "Tabula Rasa");
    await add("Helmet", "Goldrim");
    await add("Gloves", "Lochtonial Caress");
    await add("Boots", "Wanderlust");
    await add("Belt", "Belt of the Deceiver");
    await add("Amulet", "Astramentis");
    await add("Ring 1", "Le Heup of All");
    await add("Ring 2", "Praxis");
  }
  // flasks: one unique damage/defence flask + the rest normal flasks from the skeleton
  await add("Flask 1", "Atziri's Promise");
  await add("Flask 2", "Lion's Roar");
  const total = kit.reduce((a, k) => a + (k.div || 0), 0);
  await pob.call("lua_save_build", { build_name: bn(out), overwrite: true });
  return { kit, totalDiv: total };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const spec = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
  const pob = await connect();
  const r = await pilotKit(pob, spec);
  console.log(JSON.stringify(r, null, 1));
  pob.close();
  process.exit(0);
}
