// Leveling kit for a stage: greedy, each round equips the unique (from the priced candidate list, wearable at this level)
// with the best gain ln DPS'/DPS + 0.5 ln EHP'/EHP, while the gain is >= 3% and its price <= CAP chaos.
//   node kit.mjs <in.xml> <out.xml> <level> [cap=15] [file:slot|slot,...]
// Body armour is left alone (the 6-link Tabula Rasa matters more than any leveling chest); prices from prices_lvl.json.
// A unique that leaves an attribute deficit above DEF (default 25) is skipped: one +attribute ring covers that much.
import fs from "node:fs";
import path from "node:path";
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
import { POB_SRC } from "../lib/pobsrc.mjs";
const [inF, outF, lvStr, capStr = "15", spec = "wand:Weapon 1|Weapon 2,mace:Weapon 1,staff:Weapon 1,bow:Weapon 1,quiver:Weapon 2,shield:Weapon 2,helmet:Helmet,gloves:Gloves,boots:Boots,amulet:Amulet,ring:Ring 1|Ring 2,belt:Belt"] = process.argv.slice(2);
const L = Number(lvStr), CAP = Number(capStr), DEF = Number(process.env.DEF || 25);
const SRC = POB_SRC;
const PR = Object.fromEntries(JSON.parse(fs.readFileSync("prices_lvl.json", "utf8")).map((r) => [r.label, r]));
const baseReq = {};
for (const f of fs.readdirSync(path.join(SRC, "Data/Bases"))) {
  const t = fs.readFileSync(path.join(SRC, "Data/Bases", f), "utf8");
  for (const m of t.matchAll(/itemBases\["([^"]+)"\] = \{([\s\S]*?)\n\}/g)) { const lv = (m[2].match(/req = \{([^}]*)\}/) || [])[1]?.match(/level = (\d+)/); baseReq[m[1]] = lv ? Number(lv[1]) : 1; }
}
const cands = [];
for (const part of spec.split(",")) {
  const [file, slotStr] = part.split(":");
  const raw = fs.readFileSync(path.join(SRC, "Data/Uniques", file + ".lua"), "utf8");
  for (const m of raw.matchAll(/\[\[([\s\S]*?)\]\]/g)) {
    const blk = m[1].trim(), lines = blk.split("\n").map((l) => l.trim()), name = lines[0];
    if (!PR[name] || !(PR[name].chaos4 <= CAP)) continue;
    let base = null; for (const l of lines.slice(1, 6)) { const c = l.replace(/^\{variant:[^}]*\}/, ""); if (baseReq[c] != null) base = c; }
    const rq = Math.max(Number((blk.match(/Requires Level (\d+)/) || [])[1] || 0), baseReq[base] ?? 0);
    if (rq > L) continue;
    for (const slot of slotStr.split("|")) cands.push({ name, slot, file, base, text: "Rarity: UNIQUE\n" + blk, price: PR[name].chaos4, rq });
  }
}
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(inF) });
const ratio = (r, re) => { const m = r.match(re); return m ? Number(m[2].replace(/,/g, "")) / Number(m[1].replace(/,/g, "")) : 1; };
const deficit = (r) => { let d = 0; const part = (r.split("Attribute requirements not met")[1] || ""); for (const m of part.matchAll(/needs (\d+), has (-?\d+)/g)) d = Math.max(d, Number(m[1]) - Number(m[2])); return d; };
const taken = new Set(), kit = [];
// a staff already in the main hand (from an earlier stage) blocks every offhand candidate
const xml0 = fs.readFileSync((inF), "utf8");
const w1 = (xml0.match(/<Slot [^>]*name="Weapon 1"[^>]*>/) || [""])[0].match(/itemId="(\d+)"/)?.[1];
const w1txt = (xml0.match(new RegExp(`<Item id="${w1}"[^>]*>([\\s\\S]*?)</Item>`)) || [, ""])[1];
const staffInHand = /\n\s*[\w' ]*(Staff|Branch|Lathi|Rod)\s*\n/.test(w1txt);
for (;;) {
  let best = null;
  for (const c of cands) {
    if (taken.has(c.name) && !/Ring/.test(c.slot)) continue;
    if (kit.some((k) => k.slot === c.slot)) continue;
    if (/Weapon 2/.test(c.slot) && (staffInHand && !kit.some((k) => k.slot === "Weapon 1") || kit.some((k) => k.slot === "Weapon 1" && k.file === "staff"))) continue;
    if (c.file === "staff" && kit.some((k) => k.slot === "Weapon 2")) continue;
    const r = await pob.call("lua_simulate", { itemText: c.text, slotName: c.slot });
    const g = Math.log(ratio(r, /Combined DPS: ([\d,.]+) → ([\d,.]+)/)) + 0.5 * Math.log(ratio(r, /Effective HP: ([\d,.]+) → ([\d,.]+)/));
    const d = deficit(r);
    if (d > DEF) continue;
    if (!best || g > best.g) best = { ...c, g, d, dps: ratio(r, /Combined DPS: ([\d,.]+) → ([\d,.]+)/), ehp: ratio(r, /Effective HP: ([\d,.]+) → ([\d,.]+)/) };
  }
  if (!best || best.g < 0.03) break;
  const r = await pob.call("add_item", { item_text: best.text, slot_name: best.slot });
  if (!/✅/.test(r)) { console.log("!! equip", best.name, r.slice(0, 120)); break; }
  taken.add(best.name); kit.push(best);
  console.log(`+ ${best.slot.padEnd(9)} ${best.name.padEnd(24)} DPS x${best.dps.toFixed(2)} EHP x${best.ehp.toFixed(2)}  ${best.price.toFixed(1)} c  L${best.rq}${best.d ? "  attr deficit " + best.d : ""}`);
}
const tot = kit.reduce((a, k) => a + k.price, 0);
console.log(`kit: ${kit.length} items, ${tot.toFixed(1)} c`);
fs.writeFileSync((outF.replace(/\.xml$/, ".kit.json")), JSON.stringify(kit.map(({ text, ...k }) => k), null, 1));
console.log(await pob.call("lua_save_build", { build_name: bn(outF), overwrite: true }));
pob.close(); process.exit(0);
