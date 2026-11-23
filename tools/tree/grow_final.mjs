// Leveling tree = a prefix of the final tree: greedy growth from the current allocation, candidates restricted to the
// final build's nodes (and its mastery choices), so no point spent while leveling is ever refunded.
//   node grow_final.mjs <in.xml> <out.xml> <points> <final.xml> [lifeWeight=0.5] [attrPenalty=0.01]
// Score per point = (ln DPS'/DPS + w ln EHP'/EHP - p (deficit' - deficit)) / path length; SUSTAIN=1 multiplies DPS by the
// share of uses mana/life pay for. Every mastery and every allocated main-tree node costs one point.
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { treeOf } from "../leveling/stage.mjs";
import { bn, data } from "../lib/paths.mjs";
const [inF, outF, ptsStr, finF, wStr = "0.5", pStr = "0.01"] = process.argv.slice(2);
const POINTS = Number(ptsStr), W = Number(wStr), P = Number(pStr);
const T = JSON.parse(fs.readFileSync(data("tree330.json"), "utf8"));
const fin = treeOf(finF);
const allow = new Set(fin.nodes.filter((n) => T[n] && !T[n].asc));
const xml = fs.readFileSync((inF), "utf8");
const classId = Number((xml.match(/<Spec [^>]*classId="(\d+)"/) || [])[1] ?? 0);
const start = Object.keys(T).find((k) => T[k].start === classId && !T[k].asc);
const cur0 = treeOf(inF);
const keep = cur0.nodes.filter((n) => !T[n] || T[n].asc);
let alloc = new Set(cur0.nodes.filter((n) => T[n] && !T[n].asc && n !== start));
let masteryChoice = { ...cur0.masteryEffects };
const deficitOf = (r) => { const need = {}; for (const m of r.matchAll(/(Strength|Dexterity|Intelligence): needs (\d+), has (-?\d+)/g)) need[m[1]] = Math.max(need[m[1]] ?? 0, Number(m[2]) - Number(m[3])); return Object.values(need).reduce((a, b) => a + b, 0); };
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(inF) });
const num = (t, re) => { const m = t.match(re); return m ? Number(m[1].replace(/,/g, "")) : NaN; };
async function sus() {
  if (!process.env.SUSTAIN) return 1;
  const f = (await pob.call("export_full_stats", { filter: "Mana" })) + (await pob.call("export_full_stats", { filter: "Life" }));
  const g = (k) => Number((f.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
  const mc = g("ManaPerSecondCost"), lc = g("LifePerSecondCost");
  return Math.min(1, mc > 0 ? (g("ManaRegenRecovery") + g("ManaLeechGainRate")) / mc : 1, lc > 0 ? (g("LifeRegenRecovery") + g("LifeLeechGainRate")) / lc : 1);
}
async function base() {
  const o = await pob.call("lua_get_stats", { category: "offense" });
  const d = await pob.call("lua_get_stats", { category: "defense" });
  return { dps: num(o, /\nCombinedDPS: ([-0-9.e+]+)/) * Math.max(0.01, await sus()), life: num(d, /\nTotalEHP: ([-0-9.e+]+)/) };
}
function candidates() {
  const front = new Map(), q = [], out = [];
  for (const a of [start, ...alloc]) if (T[a] && !T[a].mastery) { q.push(a); front.set(a, null); }
  while (q.length) {
    const v = q.shift();
    for (const w of T[v].adj) {
      if (front.has(w) || !allow.has(w) || T[w].mastery || alloc.has(w)) continue;
      front.set(w, v); q.push(w);
      const path = []; let x = w; while (x && !alloc.has(x) && x !== start) { path.push(x); x = front.get(x); }
      out.push({ kind: "path", target: w, path });
    }
  }
  for (const [m, e] of Object.entries(fin.masteryEffects)) {
    if (alloc.has(m) || !T[m]) continue;
    if (T[m].adj.some((a) => alloc.has(a))) { out.push({ kind: "mastery", target: m, effect: e, path: [m] }); continue; }
    // lookahead: a path whose target unlocks this mastery is also tried together with the mastery
    for (const c of out.filter((c) => c.kind === "path" && T[m].adj.includes(c.target))) out.push({ kind: "mastery", target: m, effect: e, path: [...c.path, m] });
  }
  return out;
}
let cur = await base();
cur.def = deficitOf(await pob.call("lua_simulate", { addNodes: [Number(start)] }));
console.log(`start ${alloc.size} nodes  DPS ${Math.round(cur.dps)}  EHP ${Math.round(cur.life)}  deficit ${cur.def}`);
const SUS = !!process.env.SUSTAIN;
while (alloc.size < POINTS) {
  const cands = candidates().filter((c) => alloc.size + c.path.length <= POINTS);
  if (!cands.length) break;
  let best = null;
  for (const c of cands) {
    const args = { addNodes: c.path.map(Number) };
    if (c.kind === "mastery") args.masteryEffects = { ...masteryChoice, [c.target]: c.effect };
    if (SUS && c.kind === "mastery") {
      // sustain changes (leech, regen) are invisible to lua_simulate: apply, measure, revert
      await pob.call("lua_set_tree", { nodes: [...keep, ...alloc, ...c.path].map(String), masteryEffects: args.masteryEffects });
      const b = await base();
      await pob.call("lua_set_tree", { nodes: [...keep, ...alloc].map(String), masteryEffects: masteryChoice });
      const g = (Math.log(Math.max(b.dps, 1)) - Math.log(Math.max(cur.dps, 1)) + W * (Math.log(b.life) - Math.log(cur.life))) / c.path.length;
      if (!best || g > best.g) best = { ...c, g, def: cur.def };
      continue;
    }
    const r = await pob.call("lua_simulate", args);
    let dps = num(r, /Combined DPS: [0-9,.]+ → ([0-9,.]+)/); if (isNaN(dps)) dps = cur.dps / (SUS ? 1 : 1); else if (SUS) dps *= cur.dps / Math.max(1, num(r, /Combined DPS: ([0-9,.]+) →/));
    const life = num(r, /Effective HP: [0-9,.]+ → ([0-9,.]+)/) || cur.life;
    const def = deficitOf(r);
    const g = (Math.log(Math.max(dps, 1)) - Math.log(Math.max(cur.dps, 1)) + W * (Math.log(life) - Math.log(cur.life)) - P * (def - cur.def)) / c.path.length;
    if (!best || g > best.g) best = { ...c, g, def };
  }
  // nothing improves the metric: take the cheapest path toward the final tree (it is all needed eventually)
  if (!best || best.g <= 0) { const c = cands.sort((a, b) => a.path.length - b.path.length)[0]; best = { ...c, g: 0, def: cur.def, filler: true }; }
  if (best.kind === "mastery") masteryChoice[best.target] = best.effect;
  for (const n of best.path) alloc.add(n);
  await pob.call("lua_set_tree", { nodes: [...keep, ...alloc].map(String), masteryEffects: masteryChoice });
  cur = await base(); cur.def = best.def;
  console.log(`+${String(best.path.length).padStart(2)} ${(best.kind === "mastery" ? "[M] " : "") + T[best.target].name}${best.filler ? " (filler)" : ""}`.padEnd(48) + ` ${alloc.size}/${POINTS}  DPS ${Math.round(cur.dps)}  EHP ${Math.round(cur.life)}  def ${cur.def}`);
}
fs.writeFileSync((outF.replace(/\.xml$/, ".order.txt")), [...alloc].join(",") + "\n" + JSON.stringify(masteryChoice) + "\n");
console.log(await pob.call("lua_save_build", { build_name: bn(outF), overwrite: true }));
pob.close(); process.exit(0);
