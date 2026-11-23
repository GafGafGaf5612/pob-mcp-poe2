// Assemble the build from 4–20 bands: in every slot equip the worst / median / best listing of its band, measure, save.
//   node assemble_band.mjs <base.xml> <out.xml> <worst|median|best> <band1.json> [band2.json ...]
// Later band files override earlier ones for the same slot. Listings with unmet requirements are skipped.
import fs from "node:fs";
import { execFileSync } from "node:child_process";
import { connect } from "../lib/pobmcp.mjs";
import { bn, TOOLS } from "../lib/paths.mjs";

const [base, outF, mode, ...files] = process.argv.slice(2);
const bands = {};
for (const f of files) for (const b of JSON.parse(fs.readFileSync(f, "utf8"))) if (b.slot && b.rows?.length) bands[b.slot] = b;
const pick = (rows) => {
  const ok = rows.filter((r) => !r.req && r.dps > 0).sort((a, b) => a.dps - b.dps);
  if (mode === "worst") return ok[0];
  if (mode === "best") return ok[ok.length - 1];
  return ok[Math.floor((ok.length - 1) / 2)];
};
const num = (t, re) => { const m = t.match(re); return m ? Number(m[1].replace(/,/g, "")) : NaN; };
const pob = await connect();
const B = (f) => bn(f);
await pob.call("lua_load_build", { build_name: B(base) });
const st = async () => {
  const o = await pob.call("lua_get_stats", { category: "offense" });
  const d = await pob.call("lua_get_stats", { category: "defense" });
  return { combined: num(o, /\nCombinedDPS: ([-0-9.e+]+)/), total: num(o, /\nTotalDPS: ([-0-9.e+]+)/), ehp: num(d, /\nTotalEHP: ([-0-9.e+]+)/), lifeU: num(d, /\nLifeUnreserved: ([-0-9.e+]+)/) };
};
console.log("base ", JSON.stringify(await st()));
const chosen = [];
for (const [slot, b] of Object.entries(bands)) {
  const r = pick(b.rows);
  await pob.call("add_item", { item_text: r.text, slot_name: slot });
  const sock = (r.text.match(/Sockets: ([^\n]*)/) || [])[1]?.trim() || "none";
  chosen.push({ slot, name: r.name, div: r.div, capDiv: b.capDiv, sockets: sock, bandTotal: b.total, search: b.search, filters: b.filters });
  console.log(`${slot.padEnd(10)} ${mode} of ${b.total}: ${r.name} ${r.div} div (cap ${b.capDiv}) sockets ${sock}`);
}
const s = await st();
console.log(`${mode.padEnd(6)} ${JSON.stringify(s)}`);
fs.writeFileSync(outF.replace(/\.xml$/, "_items.json"), JSON.stringify({ mode, stats: s, chosen }, null, 1));
console.log(await pob.call("lua_save_build", { build_name: B(outF), overwrite: true }));
pob.close();
try { console.log(execFileSync("node", [TOOLS + "/audit/sockets_check.mjs", outF], { encoding: "utf8" })); } catch (e) { console.log(e.stdout); }
process.exit(0);
