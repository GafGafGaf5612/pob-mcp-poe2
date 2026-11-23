// Cheapest-first searches for named items / exact mods, each listing simulated in the PoB build.
//   node trade_named.mjs <build.xml> <specs.json>
// specs: [{label, slot, name?, type?, stats?:[{id,min?,max?}], n?:8, simulate?:true}]
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { searchAndFetch, toPoB, tradeUrl } from "../lib/trade_pob.mjs";
import { bn, rates } from "../lib/paths.mjs";

const RATES = rates();
const toDiv = (p) => (p ? (p.amount * (RATES[p.currency] ?? NaN)) / RATES.divine : NaN);
const [build, specFile] = process.argv.slice(2);
const specs = JSON.parse(fs.readFileSync(specFile, "utf8"));
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(build) });
const out = [];
for (const s of specs) {
  const q = { query: { status: { option: "securable" }, stats: [{ type: "and", filters: (s.stats || []).map((f) => ({ id: f.id, value: f.option != null ? { option: f.option } : { min: f.min, max: f.max }, disabled: false })) }], filters: {} }, sort: { price: "asc" } };
  if (s.name) q.query.name = s.name;
  if (s.type) q.query.type = s.type;
  if (s.rarity) q.query.filters.type_filters = { filters: { rarity: { option: s.rarity } } };
  let r;
  try { r = await searchAndFetch(q, s.n ?? 8); } catch (e) { console.log(`\n== ${s.label}: ${e.message}`); continue; }
  console.log(`\n== ${s.label} | slot ${s.slot} | listings ${r.total} | ${tradeUrl(r.id)}`);
  for (const l of r.listings) {
    const text = toPoB(l.item);
    let pct = "", after = NaN;
    if (s.simulate !== false && s.slot) {
      const sim = await pob.call("lua_simulate", { slotName: s.slot, itemText: text });
      const m = sim.match(/Combined DPS: [0-9,]+ → ([0-9,]+)[^\n]*?\(([-+0-9.]+)%\)/);
      after = m ? Number(m[1].replace(/,/g, "")) : NaN;
      pct = m ? m[2] + "%" : (sim.includes("unchanged") ? "0%" : sim.slice(0, 80).replace(/\n/g, " "));
    }
    const div = toDiv(l.listing.price);
    const key = (l.item.explicitMods || []).map((m) => (typeof m === "string" ? m : m.description)).filter((t) => /Impale|Physical|Pride|Added Passive|Rage|more|Double|Karui|warriors/i.test(t)).join("; ");
    out.push({ label: s.label, slot: s.slot, div: Number(div.toFixed(2)), price: l.listing.price, combined: after, pct, name: `${l.item.name || ""} ${l.item.typeLine}`.trim(), key, text, search: tradeUrl(r.id) });
    console.log(`  ${div.toFixed(2).padStart(6)} div  ${isNaN(after) ? "" : "Combined " + (after / 1e6).toFixed(1) + "M "}${pct.padStart(7)}  ${key.slice(0, 110)}`);
  }
}
fs.writeFileSync(specFile.replace(/\.json$/, "_results.json"), JSON.stringify(out, null, 1));
pob.close(); process.exit(0);
