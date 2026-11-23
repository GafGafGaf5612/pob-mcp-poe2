// Machine tree builder: greedy growth from the class start, each candidate path/mastery valued by PoB itself.
//   node grow_tree.mjs <in.xml> <out.xml> <points> [lifeWeight=0.5] [depth=6] [attrPenalty=0.004]
// Score per point = (ln DPS' - ln DPS + w * (ln EHP' - ln EHP) - p * (deficit' - deficit)) / pathLength,
// deficit = attribute points still missing for gear and gems (parsed from lua_simulate).
// Mana check: a step after which the main skill's cost can no longer be paid from unreserved mana
// (export_full_stats ManaCostPayablePool < 0, e.g. Supreme Ego's +40% reservation) is rolled back and its target forbidden.
// FORBID=<node,node> excludes nodes up front. Commits with lua_set_tree each step.
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { bn, data } from "../lib/paths.mjs";
import { parsePobNumber } from "../lib/format.mjs";
const [inF, outF, ptsStr, wStr = "0.5", dStr = "6", pStr = "0.05"] = process.argv.slice(2);
const P = Number(pStr);
const deficitOf = (r) => { const need = {}; for (const m of r.matchAll(/(Strength|Dexterity|Intelligence): needs (\d+), has (-?\d+)/g)) need[m[1]] = Math.max(need[m[1]] ?? 0, Number(m[2]) - Number(m[3])); return Object.values(need).reduce((a, b) => a + b, 0); };
const POINTS = Number(ptsStr), W = Number(wStr), DEPTH = Number(dStr);
const T = JSON.parse(fs.readFileSync(data("tree330.json"), "utf8"));
const MAST = JSON.parse(fs.readFileSync(data("mast330.json"), "utf8"));
const xml = fs.readFileSync(inF, "utf8");
const classId = Number((xml.match(/<Spec [^>]*classId="(\d+)"/) || [])[1] ?? 0);
const start = Object.keys(T).find((k) => T[k].start === classId && !T[k].asc);
const allNodes = ((xml.match(/<Spec [^>]*nodes="([^"]*)"/) || [])[1] || "").split(",").filter(Boolean);
// ascendancy and cluster-jewel nodes are not part of the main graph: keep them untouched in every set_tree call
const keep = allNodes.filter((n) => !T[n] || T[n].asc);
let alloc = new Set(allNodes.filter((n) => T[n] && !T[n].asc));
let masteryChoice = {};
const forbid = new Set((process.env.FORBID || "").split(",").filter(Boolean));
async function pool() { const f = await pob.call("export_full_stats", { filter: "ManaCost" }); const g = (k) => Number((f.match(new RegExp(`"${k}": (-?[\\d.]+)`)) || [])[1]); return g("ManaCostPayablePool") - g("ManaCost"); } // >= 0: unreserved mana pays one use
const pob = await connect();
const B = (f) => bn(f);
await pob.call("lua_load_build", { build_name: B(inF) });
const num = (t, re) => { const m = t.match(re); return m ? Number(m[1].replace(/,/g, "")) : NaN; };
let isMinion = false;
async function base() {
  const o = await pob.call("lua_get_stats", { category: "offense" });
  const d = await pob.call("lua_get_stats", { category: "defense" });
  let dps = num(o, /\nCombinedDPS: ([-0-9.e+]+)/);
  const minionDps = num(o, /\nMinionCombinedDPS: ([-0-9.e+]+)/);
  if (minionDps > 0) { isMinion = true; dps = minionDps; } // PoB's minion DPS is per minion; ratios are what tree growth needs
  if (process.env.TOTEM) { // PoB shows the DPS of one totem; every totem hits the target
    const t = (await pob.call("export_full_stats", { filter: "ActiveTotemLimit" })).match(/"ActiveTotemLimit": (\d+)/);
    dps *= Math.max(1, Number(t ? t[1] : 1));
  }
  return { dps, life: num(d, /\nTotalEHP: ([-0-9.e+]+)/) };
}
const used = () => alloc.size; // every allocated main-tree node, masteries included, costs one point
function candidates() {
  // BFS over unallocated passable nodes from the current tree
  const front = new Map(); // node -> parent
  const q = [];
  for (const a of [start, ...alloc]) if (!T[a].mastery) { q.push([a, 0]); front.set(a, null); }
  const out = [];
  while (q.length) {
    const [v, d] = q.shift();
    if (d >= DEPTH) continue;
    for (const w of T[v].adj) {
      if (front.has(w) || !T[w] || T[w].asc || T[w].mastery || T[w].start != null) continue;
      if (alloc.has(w)) continue;
      front.set(w, v); q.push([w, d + 1]);
      const path = []; let x = w; while (x && !alloc.has(x) && x !== start) { path.push(x); x = front.get(x); }
      if (T[w].notable || T[w].keystone || d === 0) out.push({ kind: "path", target: w, path });
    }
  }
  // masteries adjacent to allocated nodes and not yet chosen
  for (const [m, info] of Object.entries(MAST)) {
    if (masteryChoice[m] || alloc.has(m)) continue;
    if (!T[m] || !T[m].adj.some((a) => alloc.has(a))) continue;
    for (const e of info.effects) out.push({ kind: "mastery", target: m, effect: e.effect, path: [m], label: e.stats });
  }
  return out;
}
let cur = await base();
cur.def = deficitOf(await pob.call("lua_simulate", { addNodes: [Number(start)] })); // no-op change: works without flasks
console.log(`start: ${alloc.size} nodes, DPS ${(cur.dps / 1e6).toFixed(3)}M life ${cur.life}`);
while (used() < POINTS) {
  const cands = candidates().filter((c) => used() + c.path.length <= POINTS && !c.path.some((n) => forbid.has(n)) && !forbid.has(c.target + (c.kind === "mastery" ? ":" + c.effect : "")));
  if (!cands.length) break;
  let best = null;
  for (const c of cands) {
    const args = { addNodes: c.path.map(Number) };
    if (c.kind === "mastery") args.masteryEffects = { [c.target]: c.effect };
    const r = await pob.call("lua_simulate", args);
    const dpsKey = isMinion ? "Minion Combined DPS" : "Combined DPS";
    const dpct = r.match(new RegExp(`${dpsKey}:[^\\n]*?\\(([-+]?[\\d.]+)%\\)`));
    const dps = dpct ? cur.dps * (1 + Number(dpct[1]) / 100) : cur.dps;
    const epct = r.match(/Effective HP:[^\n]*?\(([-+]?[\d.]+)%\)/);
    const life = epct ? cur.life * (1 + Number(epct[1]) / 100) : cur.life;
    const def = deficitOf(r);
    const g = (Math.log(Math.max(dps, 1)) - Math.log(Math.max(cur.dps, 1)) + W * (Math.log(life) - Math.log(cur.life)) - P * (def - cur.def)) / c.path.length;
    if (!best || g > best.g) best = { ...c, g, dps, life, def };
  }
  if (!best || best.g <= 0) { console.log("no positive candidate left"); break; }
  const prevAlloc = new Set(alloc), prevMastery = { ...masteryChoice };
  for (const n of best.path) if (best.kind === "path") alloc.add(n);
  if (best.kind === "mastery") { masteryChoice[best.target] = best.effect; alloc.add(best.target); }
  const sr = await pob.call("lua_set_tree", { nodes: [...keep, ...alloc].map(String), masteryEffects: masteryChoice });
  if (/error|fail/i.test(sr)) console.log("  !! set_tree:", sr.slice(0, 120));
  const p = await pool();
  if (!(p >= 0)) {
    alloc = prevAlloc; masteryChoice = prevMastery;
    forbid.add(best.target + (best.kind === "mastery" ? ":" + best.effect : ""));
    await pob.call("lua_set_tree", { nodes: [...keep, ...alloc].map(String), masteryEffects: masteryChoice });
    console.log(`x  ${(best.kind === "mastery" ? "[M] " + best.label : T[best.target].name).slice(0, 60)} rolled back: mana cost not payable (pool ${p})`);
    continue;
  }
  cur = await base(); cur.def = best.def;
  console.log(`+${String(best.path.length).padStart(2)}  ${(best.kind === "mastery" ? "[M] " + best.label : T[best.target].name).slice(0, 60).padEnd(60)} used ${used()}/${POINTS}  DPS ${(cur.dps / 1e6).toFixed(3)}M  EHP ${Math.round(cur.life)} attrDeficit ${cur.def}`);
}
console.log(await pob.call("lua_save_build", { build_name: B(outF), overwrite: true }));
pob.close(); process.exit(0);
