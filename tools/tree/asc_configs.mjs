// Ascendancy configurations on one skill build: 21 main lines, 13 legal bloodlines, and main+bloodline pairs.
// Enforces 8 PAID ascendancy points (main start node is free; bloodline start is paid).
//   node tools/tree/asc_configs.mjs <build.xml> <out.json> [main|all] [pure|pairs|both]
// Requires the build's main tree to be already grown; asc nodes are replaced per configuration.
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { connect } from "../lib/pobmcp.mjs";
import { bn, data } from "../lib/paths.mjs";
import { dpsOf } from "../lib/dps.mjs";

const T = JSON.parse(fs.readFileSync(data("tree330.json"), "utf8"));
const CLASSES = ["Scion", "Marauder", "Ranger", "Witch", "Duelist", "Templar", "Shadow"];
const MAINS = {
  0: [["Ascendant", 1], ["Reliquarian", 2], ["Luminary", 3]],
  1: [["Juggernaut", 1], ["Berserker", 2], ["Chieftain", 3]],
  2: [["Raider", 1], ["Deadeye", 2], ["Pathfinder", 3]],
  3: [["Occultist", 1], ["Elementalist", 2], ["Necromancer", 3]],
  4: [["Slayer", 1], ["Gladiator", 2], ["Champion", 3]],
  5: [["Inquisitor", 1], ["Hierophant", 2], ["Guardian", 3]],
  6: [["Assassin", 1], ["Trickster", 2], ["Saboteur", 3]],
};
const BLOOD = [[4, "Trialmaster"], [5, "Oshabi"], [6, "KingInTheMists"], [7, "Catarina"], [8, "Aul"], [9, "Lycia"], [10, "Olroth"], [11, "Farrul"], [12, "Delirious"], [13, "Breachlord"], [14, "Necromantic"], [15, "Brinerot"], [16, "Abyssal"]];
const START = { Ascendant: "Ascendant", Reliquarian: "Reliquarian", Luminary: "Luminary", Juggernaut: "Juggernaut", Berserker: "Berserker", Chieftain: "Chieftain", Raider: "Warden", Deadeye: "Deadeye", Pathfinder: "Pathfinder", Occultist: "Occultist", Elementalist: "Elementalist", Necromancer: "Necromancer", Slayer: "Slayer", Gladiator: "Gladiator", Champion: "Champion", Inquisitor: "Inquisitor", Hierophant: "Hierophant", Guardian: "Guardian", Assassin: "Assassin", Trickster: "Trickster", Saboteur: "Saboteur", Trialmaster: "Chaos Bloodline", Oshabi: "Oshabi Bloodline", KingInTheMists: "Nameless Bloodline", Catarina: "Catarina Bloodline", Aul: "Aul Bloodline", Lycia: "Lycia Bloodline", Olroth: "Olroth Bloodline", Farrul: "Farrul Bloodline", Delirious: "Delirious", Breachlord: "Breachlord", Necromantic: "Saresh Bloodline", Brinerot: "Velka Bloodline", Abyssal: "Abyssal Bloodline" };

export function graph(asc, freeStart) {
  const ids = Object.keys(T).filter((k) => T[k].asc === asc);
  const start = ids.find((k) => T[k].name.trim() === (START[asc] || asc)) || ids.find((k) => !T[k].notable && T[k].adj.filter((a) => ids.includes(a)).length >= 3);
  if (!start) return null;
  const par = new Map([[start, null]]), q = [start];
  while (q.length) { const v = q.shift(); for (const w of T[v].adj) if (ids.includes(w) && !par.has(w)) { par.set(w, v); q.push(w); } }
  const path = (n) => { const p = []; for (let x = n; x && x !== start; x = par.get(x)) p.push(x); return p; };
  const nots = ids.filter((k) => T[k].notable && par.has(k));
  const sets = [];
  const rec = (i, chosen) => {
    if (i === nots.length) {
      if (!chosen.length) return; // a config with no notable is not an ascendancy build
      const nodes = new Set(chosen.flatMap(path));
      const cost = nodes.size + (freeStart ? 0 : 1);
      if (cost <= 8) sets.push({ notables: chosen, nodes: [...nodes], cost });
      return;
    }
    rec(i + 1, chosen); rec(i + 1, [...chosen, nots[i]]);
  };
  rec(0, []);
  // maximal sets only (no set contained in a larger one with the same cost)
  const max = sets.filter((s) => !sets.some((o) => o !== s && o.cost <= s.cost && s.notables.every((n) => o.notables.includes(n)) && o.notables.length > s.notables.length));
  return { start, sets: max };
}

function ascPaid(nodes) {
  const by = {};
  for (const n of nodes) { const a = T[n]?.asc; if (a) (by[a] ??= []).push(n); }
  let paid = 0;
  for (const [a, list] of Object.entries(by)) {
    const main = /Ascendant|Reliquarian|Luminary|Juggernaut|Berserker|Chieftain|Raider|Deadeye|Pathfinder|Occultist|Elementalist|Necromancer|Slayer|Gladiator|Champion|Inquisitor|Hierophant|Guardian|Assassin|Trickster|Saboteur/.test(a);
    paid += list.length - (main ? 1 : 0);
  }
  return paid;
}

export async function ascConfigs(pob, { build, out, skill, scope = "main", blood = "both" } = {}) {
  const xml = fs.readFileSync(build, "utf8");
  const spec = xml.match(/<Spec [^>]*>/)[0];
  const classId = Number((spec.match(/classId="(\d+)"/) || [])[1] || 0);
  const all = (spec.match(/nodes="([^"]*)"/)[1] || "").split(",").filter(Boolean);
  const mainNodes = all.filter((n) => !T[n]?.asc);
  const me = Object.fromEntries([...((spec.match(/masteryEffects="([^"]*)"/) || [])[1] || "").matchAll(/\{(\d+),(\d+)\}/g)].map((m) => [m[1], Number(m[2])]));
  await pob.call("lua_load_build", { build_name: bn(build) });
  const rows = [];
  const measure = async (nodes, ascId, secId) => {
    const r = await pob.call("lua_set_tree", { nodes, classId, ascendClassId: ascId, secondaryAscendClassId: secId, masteryEffects: me });
    if (/error|fail|invalid/i.test(r)) return { err: r.slice(0, 120) };
    const d = await dpsOf(pob, { skill });
    return { dps: d.dps, raw: d.rawDps, ehp: d.ehp, paid: ascPaid(nodes), sus: d.sus };
  };
  const mains = scope === "all" ? Object.entries(MAINS).flatMap(([cid, list]) => list.map(([name, id]) => ({ classId: Number(cid), name, id }))) : (MAINS[classId] || []).map(([name, id]) => ({ name, id, classId }));
  for (const m of mains) {
    const g = graph(m.name, true);
    if (!g) { rows.push({ kind: "main", asc: m.name, err: "no graph" }); continue; }
    let best = null;
    for (const s of g.sets) {
      const nodes = [...mainNodes, g.start, ...s.nodes].map(String);
      const r = await measure(nodes, m.id, 0);
      if (r.err) continue;
      const row = { kind: "main", asc: m.name, ascId: m.id, classId: m.classId, set: s.notables.map((n) => T[n].name).join(" + ") || "(none)", cost: s.cost, ...r };
      const score = Math.log(Math.max(r.dps, 1)) + 0.5 * Math.log(Math.max(r.ehp, 1));
      if (!best || score > best.score) best = { ...row, score, nodes };
    }
    if (best) { rows.push(best); console.log(`MAIN ${m.name.padEnd(12)} best ${(best.dps / 1e6).toFixed(3)}M EHP ${Math.round(best.ehp)} paid ${best.paid} <- ${best.set}`); }
    else rows.push({ kind: "main", asc: m.name, ascId: m.id, classId: m.classId, err: "no set" });
  }
  if (blood !== "none") {
    for (const [id, name] of BLOOD) {
      const g = graph(name, false);
      if (!g) { rows.push({ kind: "blood", asc: name, err: "no graph" }); continue; }
      let best = null;
      for (const s of g.sets) {
        const nodes = [...mainNodes, g.start, ...s.nodes].map(String);
        const r = await measure(nodes, 0, id);
        if (r.err) continue;
        const row = { kind: "blood", asc: name, ascId: id, set: s.notables.map((n) => T[n].name).join(" + ") || "(none)", cost: s.cost, ...r };
        const score = Math.log(Math.max(r.dps, 1)) + 0.5 * Math.log(Math.max(r.ehp, 1));
        if (!best || score > best.score) best = { ...row, score };
      }
      if (best) { rows.push(best); console.log(`BLOOD ${name.padEnd(14)} best ${(best.dps / 1e6).toFixed(3)}M EHP ${Math.round(best.ehp)} paid ${best.paid} <- ${best.set}`); }
      else rows.push({ kind: "blood", asc: name, ascId: id, err: "no set" });
    }
  }
  fs.writeFileSync(out, JSON.stringify(rows, null, 1));
  return rows;
}

export async function ascPairs(pob, { skill, mainRows, out } = {}) {
  const rows = [];
  const score = (r) => Math.log(Math.max(r.dps, 1)) + 0.5 * Math.log(Math.max(r.ehp, 1));
  for (const main of (mainRows || []).slice(0, 3)) {
    if (main.kind !== "main" || !main.build) continue;
    const xml = fs.readFileSync(main.build, "utf8");
    const spec = xml.match(/<Spec [^>]*>/)[0];
    const classId = Number((spec.match(/classId="(\d+)"/) || [])[1] || 0);
    const all = (spec.match(/nodes="([^"]*)"/)[1] || "").split(",").filter(Boolean);
    const mainTree = all.filter((n) => !T[n]?.asc);
    const me = Object.fromEntries([...((spec.match(/masteryEffects="([^"]*)"/) || [])[1] || "").matchAll(/\{(\d+),(\d+)\}/g)].map((m) => [m[1], Number(m[2])]));
    await pob.call("lua_load_build", { build_name: bn(main.build) });
    const gm = graph(main.asc, true);
    if (!gm) continue;
    // best main set at each cost 1..5 (so a bloodline can take the rest of the 8 points)
    const byCost = {};
    for (const s of gm.sets) {
      if (s.cost < 1 || s.cost > 5) continue;
      const nodes = [...mainTree, gm.start, ...s.nodes].map(String);
      const r = await pob.call("lua_set_tree", { nodes, classId, ascendClassId: main.ascId, masteryEffects: me });
      if (/error|fail|invalid/i.test(r)) continue;
      const d = await dpsOf(pob, { skill });
      if (!byCost[s.cost] || score(d) > score(byCost[s.cost].d)) byCost[s.cost] = { s, d };
    }
    for (const [mc, bestMain] of Object.entries(byCost)) {
      const mainCost = Number(mc);
      for (const [id, name] of BLOOD) {
        const g = graph(name, false);
        if (!g) continue;
        let best = null;
        for (const bs of g.sets) {
          if (mainCost + bs.cost > 8) continue;
          const nodes = [...mainTree, gm.start, ...bestMain.s.nodes, g.start, ...bs.nodes].map(String);
          const r = await pob.call("lua_set_tree", { nodes, classId, ascendClassId: main.ascId, secondaryAscendClassId: id, masteryEffects: me });
          if (/error|fail|invalid/i.test(r)) continue;
          const d = await dpsOf(pob, { skill });
          const row = {
            kind: "pair", main: main.asc, blood: name, bloodId: id, mainId: main.ascId, className: main.className,
            asc: `${main.asc} + ${name}`, set: `${bestMain.s.notables.map((n) => T[n].name).join(" + ")} || ${bs.notables.map((n) => T[n].name).join(" + ")}`,
            cost: mainCost + bs.cost, paid: mainCost + bs.cost,
            dps: d.dps, raw: d.rawDps, ehp: d.ehp, sus: d.sus, build: main.build, nodes,
          };
          if (!best || score(row) > score(best)) best = row;
        }
        if (best) { rows.push(best); console.log(`PAIR ${main.asc}(${mc}) + ${name}: ${(best.dps / 1e6).toFixed(3)}M EHP ${Math.round(best.ehp)}`); }
      }
    }
  }
  fs.writeFileSync(out, JSON.stringify(rows, null, 1));
  return rows;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [build, out, scope = "main", blood = "both"] = process.argv.slice(2);
  const skill = JSON.parse(fs.readFileSync(process.env.SKILL_JSON || data("skill_catalog.json"), "utf8"));
  const name = process.env.SKILL || "";
  const s = Array.isArray(skill) ? skill.find((x) => x.name === name) : skill.skills?.find((x) => x.name === name);
  const pob = await connect();
  const rows = await ascConfigs(pob, { build, out, skill: s, scope, blood });
  console.log(`rows ${rows.length}`);
  pob.close();
  process.exit(0);
}
