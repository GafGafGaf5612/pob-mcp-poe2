// Ascendancy order while leveling: among the final build's ascendancy nodes, the connected set of k points that contains
// the nodes already taken and scores best now (ln DPS + 0.5 ln EHP). Labs: 2, 4, 6, 8 points.
//   node asc_pick.mjs <in.xml> <out.xml> <k> <final.xml>
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { treeOf } from "../leveling/stage.mjs";
import { bn, data } from "../lib/paths.mjs";
const [inF, outF, kStr, finF] = process.argv.slice(2);
const K = Number(kStr);
const T = JSON.parse(fs.readFileSync(data("tree330.json"), "utf8"));
const fin = treeOf(finF).nodes.filter((n) => T[n]?.asc);
const cur = treeOf(inF);
const main = cur.nodes.filter((n) => T[n] && !T[n].asc);
const have = cur.nodes.filter((n) => T[n]?.asc);
const root = fin.find((n) => T[n].start != null || !fin.some((m) => m !== n && T[m].adj.includes(n) && false)) ;
// the ascendancy start is the final node whose name equals the ascendancy (no point cost)
const xml = fs.readFileSync((inF), "utf8");
const ascName = (xml.match(/ascendClassName="([^"]+)"/) || [])[1];
const start = fin.find((n) => T[n].name === ascName) || root;
const pts = fin.filter((n) => n !== start);
// connected subsets of size K containing `have`, grown from the start
const sets = new Set();
function grow(set) {
  if (set.length === K) { sets.add([...set].sort().join(",")); return; }
  for (const n of pts) {
    if (set.includes(n)) continue;
    if (!T[n].adj.some((a) => a === start || set.includes(a))) continue;
    grow([...set, n]);
  }
}
const base = have.filter((n) => n !== start);
grow(base);
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(inF) });
const num = (t, re) => { const m = t.match(re); return m ? Number(m[1]) : NaN; };
let best = null;
for (const s of sets) {
  const nodes = [...main, start, ...s.split(",")];
  await pob.call("lua_set_tree", { nodes, masteryEffects: cur.masteryEffects });
  const o = await pob.call("lua_get_stats", { category: "offense" });
  const d = await pob.call("lua_get_stats", { category: "defense" });
  const dps = num(o, /\nCombinedDPS: ([-0-9.e+]+)/), ehp = num(d, /\nTotalEHP: ([-0-9.e+]+)/);
  const sc = Math.log(Math.max(1, dps)) + 0.5 * Math.log(Math.max(1, ehp));
  console.log(`${s.split(",").map((n) => T[n].name).join(" + ").padEnd(90)} DPS ${Math.round(dps)} EHP ${Math.round(ehp)}`);
  if (!best || sc > best.sc) best = { s, sc, dps, ehp };
}
console.log("BEST:", best.s.split(",").map((n) => T[n].name).join(" + "));
await pob.call("lua_set_tree", { nodes: [...main, start, ...best.s.split(",")], masteryEffects: cur.masteryEffects });
console.log(await pob.call("lua_save_build", { build_name: bn(outF), overwrite: true }));
pob.close(); process.exit(0);
