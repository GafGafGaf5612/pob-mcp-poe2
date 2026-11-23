// "Piece" items (uniques, gems, magic flasks): cheapest-first search, price = 4th cheapest listing (rule 4–20).
//   node price_named.mjs <specs.json> <out.json>
// spec: {label, query}  (query = trade API "query" object without status/sort; price in chaos-equivalent)
import fs from "node:fs";
import { searchAndFetch, tradeUrl } from "../lib/trade_pob.mjs";
import { rates } from "../lib/paths.mjs";
const RATES = rates();
const [specF, outF] = process.argv.slice(2);
const out = [];
for (const s of JSON.parse(fs.readFileSync(specF, "utf8"))) {
  const body = { query: { status: { option: "securable" }, ...s.query }, sort: { price: "asc" } };
  let r;
  try { r = await searchAndFetch(body, 10); } catch (e) { console.log(`${s.label}: ${e.message}`); continue; }
  const prices = r.listings.map((l) => l.listing.price && (l.listing.price.amount * (RATES[l.listing.price.currency] ?? NaN))).filter((x) => x === x);
  const p4 = prices[Math.min(3, prices.length - 1)];
  const row = { label: s.label, total: r.total, chaos4: p4, div4: p4 / RATES.divine, cheapest: prices[0], search: tradeUrl(r.id), text4: r.listings[3] ? Buffer.from(r.listings[3].item.extended?.text || "", "base64").toString("utf8") : "" };
  out.push(row);
  console.log(`${s.label.padEnd(34)} lots ${String(r.total).padStart(5)}  4th cheapest ${p4?.toFixed(1)} c (${(p4 / RATES.divine).toFixed(3)} div)  cheapest ${prices[0]?.toFixed(1)} c  ${tradeUrl(r.id)}`);
}
fs.writeFileSync(outF, JSON.stringify(out, null, 1));
process.exit(0);
