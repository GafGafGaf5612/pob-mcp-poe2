// Greedy trim: remove N passive points (leaf nodes only, connectivity kept) with the least loss of
// ln(DPS) + w*ln(EHP) - p*attributeDeficit (same metric as grow_tree.mjs).
//   node trim_tree.mjs <in.xml> <out.xml> <points> [level] [w=0.5] [p=0.004]
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { bn, data } from "../lib/paths.mjs";
const [inF, outF, nStr, level, wStr = "0.5", pStr = "0.004"] = process.argv.slice(2);
const W = Number(wStr), P = Number(pStr);
const deficitOf = (r) => { const need = {}; for (const m of r.matchAll(/(Strength|Dexterity|Intelligence): needs (\d+), has (-?\d+)/g)) need[m[1]] = Math.max(need[m[1]] ?? 0, Number(m[2]) - Number(m[3])); return Object.values(need).reduce((a, b) => a + b, 0); };
const N = Number(nStr);
const T = JSON.parse(fs.readFileSync(data("tree330.json"), "utf8"));
let xml = fs.readFileSync(inF, "utf8");
const specTag = xml.match(/<Spec [^>]*>/)[0];
let alloc = new Set(specTag.match(/nodes="([^"]*)"/)[1].split(","));
const classId = Number((specTag.match(/classId="(\d+)"/) || [])[1] ?? 0);
const start = Object.keys(T).find((k) => T[k].start === classId && !T[k].asc);
const main = () => [...alloc].filter((n) => T[n] && !T[n].asc);
function reach(set) {
  const seen = new Set([start]); const q = [start];
  while (q.length) { const v = q.pop(); for (const w of T[v].adj) if (set.has(w) && !seen.has(w) && !T[w].asc && !T[w].mastery) { seen.add(w); q.push(w); } }
  return seen;
}
// cluster proxy sockets are allocated without a tree path; every other socket (incl. large-cluster sockets) must stay reachable
const reach0 = reach(alloc);
const proxy = new Set([...alloc].filter((n) => T[n] && T[n].jewel && !reach0.has(n)));
function connected(set) {
  const seen = reach(set);
  const pathOk = [...set].filter((n) => T[n] && !T[n].asc && !T[n].mastery && !proxy.has(n)).every((n) => seen.has(n));
  // an allocated mastery needs at least one allocated neighbour, otherwise PoB drops it on load
  const masteryOk = [...set].filter((n) => T[n] && T[n].mastery).every((m) => T[m].adj.some((a) => set.has(a) && !T[a].mastery));
  return pathOk && masteryOk;
}
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(inF) });
const st0 = await pob.call("lua_get_stats", { category: "all" });
const g0 = (k) => Number((st0.match(new RegExp(`\\n${k}: ([-0-9.e+]+)`)) || [])[1]);
const base = { dps: g0("CombinedDPS"), ehp: g0("TotalEHP") };
const removed = [];
for (let k = 0; k < N; k++) {
  const KEEP = new Set((process.env.KEEP || "").split(",").filter(Boolean));
  const cands = main().filter((n) => !KEEP.has(n) && n !== start && !T[n].jewel && !T[n].keystone && !T[n].mastery).filter((n) => {
    if (T[n].mastery) return true;
    const s = new Set(alloc); s.delete(n); return connected(s);
  });
  let best = null;
  for (const n of cands) {
    const r = await pob.call("lua_simulate", { removeNodes: [Number(n), ...removed.map(Number)] });
    const m = r.match(/Combined DPS: ([0-9,]+) → ([0-9,]+)/);
    const life = r.match(/Effective HP: ([0-9,.]+) → ([0-9,.]+)/);
    const after = m ? Number(m[2].replace(/,/g, "")) : base.dps;
    const lifeAfter = life ? Number(life[2].replace(/,/g, "")) : base.ehp;
    const score = Math.log(Math.max(after, 1)) + W * Math.log(lifeAfter) - P * deficitOf(r);
    if (!best || score > best.score) best = { n, score, after, lifeAfter, name: T[n].name };
  }
  removed.push(best.n); alloc.delete(best.n);
  console.log(`  -${k + 1} ${best.n} ${best.name.padEnd(34)} DPS after ${(best.after / 1e6).toFixed(3)}M EHP ${Math.round(best.lifeAfter)}`);
}
pob.close();
// write the trimmed spec (drop mastery effects of removed masteries) and optional level
let tag = specTag.replace(/nodes="[^"]*"/, `nodes="${[...alloc].join(",")}"`);
tag = tag.replace(/masteryEffects="([^"]*)"/, (m, v) => `masteryEffects="${v.split("},{").map((s) => s.replace(/[{}]/g, "")).filter((s) => !removed.includes(s.split(",")[0])).map((s) => `{${s}}`).join(",")}"`);
xml = xml.replace(specTag, tag);
if (level) xml = xml.replace(/(<Build [^>]*?)level="\d+"/, `$1level="${level}"`);
fs.writeFileSync(outF, xml);
console.log(`saved ${outF}; removed ${removed.length} nodes`);
process.exit(0);
