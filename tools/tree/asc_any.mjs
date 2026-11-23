// Generic ascendancy search for any class: every notable set within 8 points for each of the class's ascendancies, measured in PoB.
// Score = ln DPS + w ln EHP vs the build as loaded. Applies and saves the best.   node asc_any.mjs <in.xml> <out.xml> [w=0.5]
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { num } from "../lib/gemlab.mjs";
import { bn, data } from "../lib/paths.mjs";
const [inF, outF, wStr = "0.5"] = process.argv.slice(2);
const W = Number(wStr);
const T = JSON.parse(fs.readFileSync(data("tree330.json"), "utf8"));
const CLASS_ASC = { 0: [["Ascendant", 1]], 1: [["Juggernaut", 1], ["Berserker", 2], ["Chieftain", 3]], 2: [["Raider", 1, "Warden"], ["Deadeye", 2], ["Pathfinder", 3]],
  3: [["Occultist", 1], ["Elementalist", 2], ["Necromancer", 3]], 4: [["Slayer", 1], ["Gladiator", 2], ["Champion", 3]],
  5: [["Inquisitor", 1], ["Hierophant", 2], ["Guardian", 3]], 6: [["Assassin", 1], ["Trickster", 2], ["Saboteur", 3]] };
const xml = fs.readFileSync(inF, "utf8");
const spec = xml.match(/<Spec [^>]*>/)[0];
const classId = Number(spec.match(/classId="(\d+)"/)[1]);
const main = spec.match(/nodes="([^"]*)"/)[1].split(",").filter((n) => n && !T[n]?.asc);
const me = Object.fromEntries([...((spec.match(/masteryEffects="([^"]*)"/) || [])[1] || "").matchAll(/\{(\d+),(\d+)\}/g)].map((m) => [m[1], Number(m[2])]));
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(inF) });
const meas = async () => { const o = await pob.call("lua_get_stats", { category: "offense" }); const d = await pob.call("lua_get_stats", { category: "defense" });
  const t = process.env.TOTEM ? Math.max(1, Number(((await pob.call("export_full_stats", { filter: "ActiveTotemLimit" })).match(/"ActiveTotemLimit": (\d+)/) || [])[1] || 1)) : 1;
  let sus = 1;
  if (process.env.SUSTAIN) { const f = (await pob.call("export_full_stats", { filter: "Mana" })) + (await pob.call("export_full_stats", { filter: "Life" })); const g = (k) => Number((f.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
    const mc = g("ManaPerSecondCost"), lc = g("LifePerSecondCost"); sus = Math.min(1, mc > 0 ? (g("ManaRegenRecovery") + g("ManaLeechGainRate")) / mc : 1, lc > 0 ? (g("LifeRegenRecovery") + g("LifeLeechGainRate")) / lc : 1); }
  return { dps: num(o, "CombinedDPS") * t * sus, ehp: num(d, "TotalEHP"), totems: t, sus }; }; // TOTEM=1: x number of totems (PoB shows one)
await pob.call("lua_set_tree", { nodes: main, classId, ascendClassId: 0, masteryEffects: me });
const base = await meas();
console.log(`no ascendancy: DPS ${(base.dps / 1e6).toFixed(3)}M EHP ${Math.round(base.ehp)}`);
let best = null;
for (const [ascName, id, startName = ascName] of CLASS_ASC[classId]) {
  const names = ascName === "Raider" ? ["Raider", "Warden"] : [ascName];
  const ids = Object.keys(T).filter((k) => names.includes(T[k].asc));
  const start = ids.find((k) => T[k].name.trim() === startName);
  const par = new Map([[start, null]]); const q = [start];
  while (q.length) { const v = q.shift(); for (const w of T[v].adj) if (ids.includes(w) && !par.has(w)) { par.set(w, v); q.push(w); } }
  const pathTo = (n) => { const p = []; for (let x = n; x && x !== start; x = par.get(x)) p.push(x); return p; };
  const nots = [...par.keys()].filter((k) => T[k].notable);
  const seen = new Set();
  for (let mask = 1; mask < 1 << nots.length; mask++) {
    const pick = nots.filter((_, i) => mask & (1 << i));
    const nodes = new Set(pick.flatMap(pathTo));
    if (nodes.size > 8) continue;
    if (nots.some((n) => !pick.includes(n) && new Set([...nodes, ...pathTo(n)]).size <= 8)) continue; // maximal sets only
    const key = [...nodes].sort().join(","); if (seen.has(key)) continue; seen.add(key);
    await pob.call("lua_set_tree", { nodes: [...main, start, ...nodes], classId, ascendClassId: id, masteryEffects: me });
    const s = await meas();
    const score = Math.log(s.dps / base.dps) + W * Math.log(s.ehp / base.ehp);
    const label = `${ascName === "Raider" ? "Warden" : ascName}: ${pick.map((n) => T[n].name).join(", ")}`;
    if (!best || score > best.score) best = { score, label, nodes: [...main, start, ...nodes], id, ...s };
  }
  console.log(`${ascName.padEnd(12)} best so far: ${best.label} DPS ${(best.dps / 1e6).toFixed(3)}M EHP ${Math.round(best.ehp)}`);
}
await pob.call("lua_set_tree", { nodes: best.nodes, classId, ascendClassId: best.id, masteryEffects: me });
console.log(`BEST ${best.label} DPS ${(best.dps / 1e6).toFixed(3)}M EHP ${Math.round(best.ehp)} totems ${best.totems} score ${best.score.toFixed(3)}`);
console.log(await pob.call("lua_save_build", { build_name: bn(outF), overwrite: true }));
pob.close(); process.exit(0);
