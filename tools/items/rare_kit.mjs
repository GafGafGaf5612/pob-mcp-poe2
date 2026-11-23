// Rare 5-div kit: 4th-cheapest real listings for body/armour/jewellery/shield with the stats the build needs.
//   node tools/items/rare_kit.mjs [out.json]
// Prices are chaos-equivalent, rule 4-20 (4th cheapest), date-stamped by the trade search id.
import fs from "node:fs";
import { searchAndFetch, toPoB, tradeUrl } from "../lib/trade_pob.mjs";
import { rates } from "../lib/paths.mjs";
const OUT = process.argv[2] || "rare_kit.json";
const R = rates();
const STATS = {
  life: "pseudo.pseudo_total_life",
  fire: "pseudo.pseudo_total_fire_resistance",
  cold: "pseudo.pseudo_total_cold_resistance",
  light: "pseudo.pseudo_total_lightning_resistance",
  str: "pseudo.pseudo_total_strength",
  dex: "pseudo.pseudo_total_dexterity",
  int: "pseudo.pseudo_total_intelligence",
};
const SPECS = [
  { slot: "Body Armour", cat: "armour.chest", cap: 2.0, links: 6, stats: [["life", 90], ["fire", 30], ["cold", 30]] },
  { slot: "Helmet", cat: "armour.helmet", cap: 0.35, stats: [["life", 70], ["fire", 30], ["cold", 30]] },
  { slot: "Gloves", cat: "armour.gloves", cap: 0.25, stats: [["life", 60], ["light", 30]] },
  { slot: "Boots", cat: "armour.boots", cap: 0.25, stats: [["life", 60], ["fire", 30], ["cold", 30]] },
  { slot: "Belt", cat: "accessory.belt", cap: 0.2, stats: [["life", 80], ["cold", 30], ["light", 30]] },
  { slot: "Ring 1", cat: "accessory.ring", cap: 0.2, stats: [["life", 50], ["fire", 25], ["light", 25]] },
  { slot: "Ring 2", cat: "accessory.ring", cap: 0.2, stats: [["life", 50], ["fire", 25], ["cold", 25]] },
  { slot: "Amulet", cat: "accessory.amulet", cap: 0.2, stats: [["life", 50], ["cold", 25], ["int", 20]] },
  { slot: "Weapon 2", cat: "armour.shield", cap: 0.25, stats: [["life", 70], ["fire", 30], ["cold", 30]] },
];
const out = [];
for (const s of SPECS) {
  let cap = s.cap * R.divine;
  let row = null;
  for (let relax = 0; relax < 3 && !row; relax++) {
    const stats = s.stats.map(([k, v]) => ({ id: STATS[k], value: { min: Math.max(10, v - relax * 10) } }));
    const body = {
      query: {
        status: { option: "securable" },
        stats: [{ type: "and", filters: stats }],
        filters: {
          type_filters: { filters: { category: { option: s.cat }, rarity: { option: "nonunique" } } },
          ...(s.links ? { socket_filters: { filters: { links: { min: s.links } } } } : {}),
          trade_filters: { filters: { price: { max: Math.round(cap) } } },
        },
      },
      sort: { price: "asc" },
    };
    try {
      const r = await searchAndFetch(body, 10);
      const prices = r.listings.map((l) => l.listing.price && l.listing.price.amount * (R[l.listing.price.currency] ?? NaN)).filter((x) => x > 0).sort((a, b) => a - b);
      if (r.total >= 4 && prices.length >= 4) {
        const l = r.listings[3];
        row = { slot: s.slot, total: r.total, div4: prices[3] / R.divine, chaos4: prices[3], search: tradeUrl(r.id), text4: toPoB(l.item), name: `${l.item.name || ""} ${l.item.typeLine}`.trim(), relax };
      }
    } catch (e) { console.log(`${s.slot}: ${e.message}`); }
    if (!row) { cap *= 1.6; }
  }
  if (row) { out.push(row); console.log(`${row.slot.padEnd(12)} ${row.total} lots, 4th ${row.div4.toFixed(3)} div, ${row.name}${row.relax ? " (relaxed " + row.relax + ")" : ""}`); }
  else { out.push({ slot: s.slot, err: "no band" }); console.log(`${s.slot}: no band`); }
}
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
const total = out.reduce((a, r) => a + (r.div4 || 0), 0);
console.log(`total 4th-lot kit: ${total.toFixed(3)} div`);
