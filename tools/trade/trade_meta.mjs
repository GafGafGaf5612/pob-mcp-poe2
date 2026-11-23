// Fetch trade filter metadata (categories, filter keys) once; saved to trade_filters.json.
import fs from "node:fs";
const SESSION = (fs.readFileSync(new URL("../../.poe-session.env", import.meta.url), "utf8").match(/^POE_SESSION_ID=(.*)$/m) || [])[1]?.replace(/["\s]/g, "");
const r = await fetch("https://www.pathofexile.com/api/trade/data/filters", { headers: { "User-Agent": "pob-mcp-budget-check/0.1", Cookie: `POESESSID=${SESSION}` } });
const j = await r.json();
fs.writeFileSync("trade_filters.json", JSON.stringify(j, null, 1));
for (const g of j.result) {
  console.log(`[${g.id}] ` + g.filters.map((f) => f.id).join(", "));
  for (const f of g.filters) if (f.id === "category") console.log("  categories: " + f.option.options.filter((o) => /staff|helmet|boots|ring|flask|jewel/i.test(o.id || "")).map((o) => `${o.id}=${o.text}`).join("; "));
  for (const f of g.filters) if (f.id === "price") console.log("  price options: " + (f.option?.options || []).slice(0, 8).map((o) => `${o.id}=${o.text}`).join("; "));
}
