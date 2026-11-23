// Add immunity / avoidance nodes (path + mastery effects) to a build's tree, then trim the same number of points back: greedy removal
// of leaf nodes (tree stays connected, added nodes kept) with the smallest loss of sqrt(main DPS x clear-link DPS) x sqrt(EHP); masteries and
// flask / leech / mana-sustain nodes are never trimmed (PoB counts flasks as permanent and does not check mana), attributes stay >= requirements.
//   node imm_tree.mjs <in.xml> <out.xml> <node,node,...> [mastery:effect,...] [trim=auto]
// trim=auto removes as many points as were added (masteries count as points).
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { bn, data } from "../lib/paths.mjs";
const [inF, outF, addS, mastS = "", trimS = "auto"] = process.argv.slice(2);
const T = JSON.parse(fs.readFileSync(data("tree330.json"), "utf8"));
const S = JSON.parse(fs.readFileSync(data("tree330_stats.json"), "utf8"));
let xml = fs.readFileSync(inF, "utf8");
const specTag = xml.match(/<Spec [^>]*>/)[0];
const classId = Number(specTag.match(/classId="(\d+)"/)[1]);
const alloc = new Set(specTag.match(/nodes="([^"]*)"/)[1].split(",").filter(Boolean));
const me = Object.fromEntries([...((specTag.match(/masteryEffects="([^"]*)"/) || [])[1] || "").matchAll(/\{(\d+),(\d+)\}/g)].map((m) => [m[1], m[2]]));
const add = addS.split(",").filter(Boolean);
for (const n of add) alloc.add(n);
for (const p of mastS.split(",").filter(Boolean)) { const [n, e] = p.split(":"); me[n] = e; alloc.add(n); }
const N = trimS === "auto" ? add.length + mastS.split(",").filter(Boolean).filter((p) => !add.includes(p.split(":")[0])).length : Number(trimS);
const start = Object.keys(T).find((k) => T[k].start === classId && !T[k].asc);
const KEEP = new Set([...add, ...mastS.split(",").filter(Boolean).map((p) => p.split(":")[0])]);
// KEEPFILE=a.xml,b.xml: nodes of those builds are never trimmed (leveling stages must stay prefixes of the next stage / the final: 0 respec)
for (const kf of (process.env.KEEPFILE || "").split(",").filter(Boolean)) {
  const st = fs.readFileSync(kf, "utf8").match(/<Spec [^>]*>/)[0];
  for (const n of st.match(/nodes="([^"]*)"/)[1].split(",").filter(Boolean)) KEEP.add(n);
}
function reach(set) {
  const seen = new Set([start]); const q = [start];
  while (q.length) { const v = q.pop(); for (const w of T[v].adj) if (set.has(w) && !seen.has(w) && !T[w].asc && !T[w].mastery) { seen.add(w); q.push(w); } }
  return seen;
}
const reach0 = reach(alloc);
const proxy = new Set([...alloc].filter((n) => T[n] && T[n].jewel && !reach0.has(n)));
function connected(set) {
  const seen = reach(set);
  const pathOk = [...set].filter((n) => T[n] && !T[n].asc && !T[n].mastery && !proxy.has(n)).every((n) => seen.has(n));
  const masteryOk = [...set].filter((n) => T[n] && T[n].mastery).every((m) => T[m].adj.some((a) => set.has(a) && !T[a].mastery));
  return pathOk && masteryOk;
}
if (!connected(alloc)) { console.log("added path is not connected to the tree"); process.exit(1); }
const writeSpec = (nodes, mes) => {
  let tag = specTag.replace(/nodes="[^"]*"/, `nodes="${[...nodes].join(",")}"`);
  const mv = Object.entries(mes).filter(([n]) => nodes.has(n)).map(([n, e]) => `{${n},${e}}`).join(",");
  tag = /masteryEffects="/.test(tag) ? tag.replace(/masteryEffects="[^"]*"/, `masteryEffects="${mv}"`) : tag.replace("<Spec ", `<Spec masteryEffects="${mv}" `);
  return xml.replace(specTag, tag);
};
const tmp = `_it_${outF}`;
fs.writeFileSync(tmp, writeSpec(alloc, me));
const pob = await connect();
const g = (t, k) => Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
const stats = async (file) => {
  await pob.call("lua_load_build", { build_name: bn(file) });
  for (const [k, v] of [["enemyIsBoss", "None"], ["enemyLevel", 83]]) await pob.call("set_config", { config_name: k, value: v });
  let t = ""; for (const x of ["CombinedDPS", "TotalEHP", "Resist", "Avoid", "Unreserved", "Life", "Str", "Dex", "Int"]) t += await pob.call("export_full_stats", { filter: x });
  return { attr: { Str: g(t, "Str"), Dex: g(t, "Dex"), Int: g(t, "Int") }, req: { Str: g(t, "ReqStr"), Dex: g(t, "ReqDex"), Int: g(t, "ReqInt") }, dps: g(t, "CombinedDPS"), ehp: g(t, "TotalEHP"), chaos: g(t, "ChaosResist"), fire: g(t, "FireResist"), cold: g(t, "ColdResist"), bleed: g(t, "BleedAvoidChance"), mana: g(t, "ManaUnreserved"), life: g(t, "Life") };
};
const s0 = await stats(inF);
const setupTxt = await pob.call("get_skill_setup", { main_only: false });
const clearG = (setupTxt.split("**Group ").slice(1).map((b) => ({ i: Number(b.match(/^(\d+)/)[1]), label: (b.match(/Label: ([^\n]+)/) || [, ""])[1].trim() })).find((x) => /^Clear/.test(x.label)) || {}).i;
const sA = await stats(tmp);
// attributes: a removal may not push Str / Dex / Int below the requirement of the gems and items (PoB does not stop it)
const ATTR = ["Str", "Dex", "Int"], LONG = { Str: "Strength", Dex: "Dexterity", Int: "Intelligence" };
const attrOf = (n) => { const o = { Str: 0, Dex: 0, Int: 0 }; for (const st of (S[n] || {}).stats || []) { let m = st.match(/^\+(\d+) to all Attributes$/); if (m) ATTR.forEach((a) => (o[a] += +m[1])); for (const a of ATTR) { m = st.match(new RegExp(`^\\+(\\d+) to (?:${LONG[a]}(?: and \\w+)?|\\w+ and ${LONG[a]})$`)); if (m) o[a] += +m[1]; } } return o; };
const have = { ...sA.attr }, need = sA.req;
console.log(`атрибуты с добавленным путём: ${ATTR.map((a) => `${a} ${have[a]}/${need[a]}`).join(", ")}`);
const removed = [];
for (let k = 0; k < N; k++) {
  // never trim what PoB cannot value: masteries (chosen on purpose: leech, flask charges), flask / leech / mana-sustain nodes
  const PROTECT = /Flask|Leech|Mana Regeneration|Mana Cost|Mana Recovery|Movement Speed|Suppress|Chaos Resistance|Avoid/; // PoB cannot value these
  const cands = [...alloc].filter((n) => T[n] && !T[n].asc && !T[n].mastery && !KEEP.has(n) && n !== start && !T[n].jewel && !T[n].keystone && !PROTECT.test(((S[n] || {}).stats || []).join(" "))).filter((n) => { const s = new Set(alloc); s.delete(n); return connected(s); })
    .filter((n) => { const d = attrOf(n); return ATTR.every((a) => have[a] - d[a] >= need[a] || d[a] === 0); });
  let best = null;
  const sim = async (n) => {
    const r = await pob.call("lua_simulate", { removeNodes: [Number(n), ...removed.map(Number)] });
    const m = r.match(/Combined DPS: ([\d,.]+) → ([\d,.]+)/), e = r.match(/Effective HP: ([\d,.]+) → ([\d,.]+)/), b = r.match(/Combined DPS: ([\d,.]+)/);
    return { dps: m ? Number(m[2].replace(/,/g, "")) : b ? Number(b[1].replace(/,/g, "")) : 1, ehp: e ? Number(e[2].replace(/,/g, "")) : s0.ehp };
  };
  // the clear link counts too (a trim that slows pack clear costs more than main-skill DPS shows): score = main x clear x EHP^0.6
  const clearRes = {};
  if (clearG) { await pob.call("set_main_skill", { group_index: clearG }); for (const n of cands) clearRes[n] = (await sim(n)).dps; await pob.call("set_main_skill", { group_index: "main" }); }
  for (const n of cands) {
    const { dps: after, ehp } = await sim(n);
    const score = Math.sqrt(after * (clearG ? clearRes[n] : after)) * Math.sqrt(ehp); // ln: 0.5 main + 0.5 clear + 0.5 EHP
    if (!best || score > best.score) best = { n, score, after, ehp, clear: clearRes[n] };
  }
  removed.push(best.n); alloc.delete(best.n);
  { const d = attrOf(best.n); for (const a of ATTR) have[a] -= d[a]; }
  console.log(`  -${k + 1} ${best.n} ${(S[best.n] || {}).name}  DPS ${(best.after / 1e6).toFixed(2)}M${best.clear ? " клир " + (best.clear / 1e6).toFixed(2) + "M" : ""} EHP ${Math.round(best.ehp)}`);
}
fs.writeFileSync(outF, writeSpec(alloc, me));
fs.unlinkSync(tmp);
const s1 = await stats(outF);
const f = (s) => `${ATTR.map((a) => `${a} ${s.attr[a]}/${s.req[a]}`).join(" ")}, DPS ${(s.dps / 1e6).toFixed(2)}M, EHP ${Math.round(s.ehp)}, жизнь ${s.life}, хаос ${s.chaos}%, огонь ${s.fire}%, холод ${s.cold}%, избегание крови ${s.bleed}%, мана свободна ${s.mana}`;
console.log(`было:  ${f(s0)}\nстало: ${f(s1)}  (DPS x${(s1.dps / s0.dps).toFixed(3)}, EHP x${(s1.ehp / s0.ehp).toFixed(3)})`);
pob.close(); process.exit(0);
