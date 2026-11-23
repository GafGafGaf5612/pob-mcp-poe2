// Repair attribute deficits after tree growth: swap the weakest leaf passives for paths to attribute nodes.
// Hard constraint, not a soft penalty: an item or gem with unmet requirements is disabled in game while PoB
// still quotes full DPS for it (AGENTS: attr_check before every handoff).
//   node tools/tree/fix_attrs.mjs <in.xml> <out.xml> [maxRounds=12]
// Keeps the point budget: every added path node is paid for by removing a leaf (degree 1, no mastery, no asc).
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { bn, data } from "../lib/paths.mjs";

const T = JSON.parse(fs.readFileSync(data("tree330.json"), "utf8"));
const S = JSON.parse(fs.readFileSync(data("tree330_stats.json"), "utf8"));
for (const k of Object.keys(T)) if (Array.isArray(T[k]?.adj)) T[k].adj = T[k].adj.map(Number);
const [inF, outF = inF, roundsStr = "12"] = process.argv.slice(2);
if (!inF) { console.error("usage: fix_attrs.mjs <in.xml> [out.xml] [rounds]"); process.exit(2); }
const ROUNDS = Number(roundsStr);
const ATTR = { Str: "Strength", Dex: "Dexterity", Int: "Intelligence" };

const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(inF) });
const xml = fs.readFileSync(inF, "utf8");
const spec = xml.match(/<Spec [^>]*>/)[0];
const classId = Number((spec.match(/classId="(\d+)"/) || [])[1] || 0);
const ascendClassId = Number((spec.match(/ascendClassId="(\d+)"/) || [])[1] || 0);
const masteryEffects = Object.fromEntries([...((spec.match(/masteryEffects="([^"]*)"/) || [])[1] || "").matchAll(/\{(\d+),(\d+)\}/g)].map((m) => [m[1], Number(m[2])]));

const g = (t, k) => Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
async function attrs() {
  let t = ""; for (const x of ["Str", "Dex", "Int"]) t += await pob.call("export_full_stats", { filter: x });
  const a = {}; const req = {}; const def = {};
  for (const k of ["Str", "Dex", "Int"]) { a[k] = g(t, k); req[k] = g(t, "Req" + k); def[k] = Math.max(0, req[k] - a[k]); }
  return { a, req, def, total: def.Str + def.Dex + def.Int };
}
async function allocated() {
  const t = await pob.call("lua_get_tree", { include_node_ids: true });
  const line = (t.match(/Node IDs: ([0-9, ]+)/) || [])[1];
  return line ? line.split(/,\s*/).filter(Boolean).map(Number) : [];
}
const gainOf = (n, k) => {
  let s = 0;
  for (const line of S[n]?.stats || []) {
    const m = line.match(new RegExp(`\\+(\\d+) to ${ATTR[k]}`));
    if (m) s += Number(m[1]);
    const both = line.match(/\+(\d+) to (Strength|Dexterity|Intelligence) and (Strength|Dexterity|Intelligence)/);
    if (both && (both[2] === ATTR[k] || both[3] === ATTR[k])) s += Number(both[1]);
  }
  return s;
};
function leafCandidates(set) {
  const deg = (n) => T[n].adj.filter((x) => set.has(x) && !T[x]?.asc).length;
  return [...set].filter((n) => !T[n]?.asc && !T[n]?.mastery && T[n]?.start == null && deg(n) === 1
    && ![...set].some((m) => T[m]?.mastery && T[m].adj.includes(n))
    && !Object.keys(ATTR).some((k) => gainOf(n, k) > 0));
}
function pathTo(set, target, maxLen = 6) {
  const par = new Map(), q = [];
  for (const a of set) { if (T[a]?.asc) continue; par.set(a, null); q.push(a); }
  while (q.length) {
    const v = q.shift();
    for (const w of T[v].adj) {
      if (T[w]?.asc || T[w]?.mastery || par.has(w)) continue;
      par.set(w, v);
      if (w === target) {
        const p = []; for (let x = w; x && !set.has(x); x = par.get(x)) p.push(x);
        const path = p.reverse();
        return path.length <= maxLen ? path : null;
      }
      q.push(w);
    }
  }
  return null;
}

let cur = await attrs();
console.log(`start: Str ${cur.a.Str}/${cur.req.Str} Dex ${cur.a.Dex}/${cur.req.Dex} Int ${cur.a.Int}/${cur.req.Int} deficit ${cur.total}`);
let nodes = await allocated();
const isNormal = (n) => T[n] && !T[n].asc;
let normalCount = nodes.filter(isNormal).length;
let changed = false;

for (let round = 0; round < ROUNDS && cur.total > 0; round++) {
  const needKey = ["Dex", "Str", "Int"].sort((x, y) => cur.def[y] - cur.def[x])[0];
  if (cur.def[needKey] <= 0) break;
  const set = new Set(nodes);
  // best attribute path for the largest deficit
  let best = null;
  for (const [id, st] of Object.entries(S)) {
    const n = Number(id);
    if (set.has(n) || T[n]?.asc || T[n]?.mastery || T[n]?.start != null) continue;
    if (gainOf(n, needKey) <= 0) continue;
    const p = pathTo(set, n);
    if (!p) continue;
    const gain = p.reduce((a, x) => a + gainOf(x, needKey), 0);
    const score = gain / p.length;
    if (!best || score > best.score) best = { path: p, gain, score };
  }
  if (!best) { console.log(`no ${needKey} path within 6 nodes`); break; }
  const k = best.path.length;
  // pay for the path: remove k weakest leaves (smallest DPS loss), never attribute nodes
  const removed = [];
  for (let i = 0; i < k; i++) {
    const leaves = leafCandidates(new Set(nodes.filter((n) => !removed.includes(n)))).filter((l) => !best.path.some((p) => T[p].adj?.includes(l)));
    if (!leaves.length) break;
    let pick = null;
    for (const l of leaves.slice(0, 12)) {
      const sim = String(await pob.call("lua_simulate", { removeNodes: [l] }));
      const md = sim.match(/Combined DPS: ([\d,.]+) → ([\d,.]+)/);
      const me = sim.match(/Effective HP: ([\d,.]+) → ([\d,.]+)/);
      const dpsRatio = md ? Number(md[2].replace(/,/g, "")) / Math.max(Number(md[1].replace(/,/g, "")), 1e-9) : 1;
      const ehpRatio = me ? Number(me[2].replace(/,/g, "")) / Math.max(Number(me[1].replace(/,/g, "")), 1e-9) : 1;
      // choose the leaf whose removal hurts the project metric least (0.35 EHP weight, same as tree growth)
      const dScore = Math.log(dpsRatio) + 0.35 * Math.log(ehpRatio);
      if (!pick || dScore > pick.dScore) pick = { l, dScore };
    }
    if (!pick) break;
    removed.push(pick.l);
  }
  if (removed.length < k) { console.log(`cannot free ${k} points (only ${removed.length} leaves)`); break; }
  nodes = nodes.filter((n) => !removed.includes(n)).concat(best.path.map(Number));
  const r = await pob.call("lua_set_tree", { nodes: nodes.map(String), classId, ascendClassId, masteryEffects });
  if (/error|fail|invalid|dropped/i.test(r)) { console.log(`set_tree: ${String(r).slice(0, 160)}`); break; }
  changed = true;
  const n2 = nodes.filter(isNormal).length;
  console.log(`+${k} ${needKey} (${best.gain}) paid by ${removed.length} leaves; nodes ${normalCount} -> ${n2}${n2 !== normalCount ? "  POINT BUDGET CHANGED" : ""}`);
  normalCount = n2;
  cur = await attrs();
  console.log(`  now Str ${cur.a.Str}/${cur.req.Str} Dex ${cur.a.Dex}/${cur.req.Dex} Int ${cur.a.Int}/${cur.req.Int} deficit ${cur.total}`);
}
if (changed) await pob.call("lua_save_build", { build_name: bn(outF), overwrite: true });
console.log(`done: deficit ${cur.total}${changed ? ", saved " + outF : ", nothing to change"}`);
pob.close(); process.exit(0);
