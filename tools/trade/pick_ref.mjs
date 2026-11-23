// Pick the reference listing for a slot by gain = ln(DPS'/DPS) + w·ln(EHP'/EHP) (full PoB simulate, EHP included).
//   node pick_ref.mjs <build.xml> <slot> <w> <trade_results.json...>
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const [build, slot, wStr, ...files] = process.argv.slice(2);
const W = Number(wStr);
const num = (t, re) => { const m = t.match(re); return m ? Number(m[1].replace(/,/g, "")) : NaN; };
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(build) });
const seen = new Set(), rows = [];
for (const f of files) for (const r of JSON.parse(fs.readFileSync(f, "utf8"))) {
  if (seen.has(r.text) || r.req) continue; seen.add(r.text);
  const sim = await pob.call("lua_simulate", { slotName: slot, itemText: r.text });
  const d0 = num(sim, /Combined DPS: ([0-9,.]+) →/), d1 = num(sim, /Combined DPS: [0-9,.]+ → ([0-9,.]+)/);
  const e0 = num(sim, /Effective HP: ([0-9,.]+) →/), e1 = num(sim, /Effective HP: [0-9,.]+ → ([0-9,.]+)/);
  const gain = (d0 && d1 ? Math.log(d1 / d0) : 0) + W * (e0 && e1 ? Math.log(e1 / e0) : 0);
  rows.push({ name: r.name, div: r.div, dps: d1 || d0, ehp: e1 || e0, gain });
}
rows.sort((a, b) => b.gain - a.gain);
for (const r of rows.slice(0, 8)) console.log(`${(r.gain * 100).toFixed(1).padStart(6)}%  ${String(r.div).padStart(5)} div  DPS ${(r.dps / 1e6).toFixed(2)}M  EHP ${Math.round(r.ehp)}  ${r.name}`);
pob.close(); process.exit(0);
