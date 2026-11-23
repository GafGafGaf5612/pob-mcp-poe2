// Mastery audit against the current tree (3_30 of PoB 2.68.1):
//  1) every allocated mastery has an effect that exists for that node in the current tree data;
//  2) every mastery we could take for 1 point (adjacent to an allocated notable) is measured in PoB (lua_set_tree, then restored):
//     score = sqrt(main DPS x clear DPS) x sqrt(EHP) (as imm_tree.mjs); compared with the cheapest point in the tree (the leaf whose
//     removal costs least). A mastery that beats the cheapest point by > 1% is a candidate mistake.
// Effects PoB cannot value (flask charges, leech, immunities, reflect, "while X" conditions) are listed separately: their value is in
// the simulations, not in DPS/EHP.
//   node mastery_audit.mjs <build.xml> [monsterLevel=83]
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { bn, data } from "../lib/paths.mjs";
import { parsePobNumber } from "../lib/format.mjs";
const [f, Ms = "83"] = process.argv.slice(2);
const T = JSON.parse(fs.readFileSync(data("tree330.json"), "utf8"));
const S = JSON.parse(fs.readFileSync(data("tree330_stats.json"), "utf8"));
const xml = fs.readFileSync(f, "utf8");
const spec = xml.match(/<Spec [^>]*>/)[0];
const nodes = spec.match(/nodes="([^"]*)"/)[1].split(",").filter(Boolean);
const me = Object.fromEntries([...((spec.match(/masteryEffects="([^"]*)"/) || [])[1] || "").matchAll(/\{(\d+),(\d+)\}/g)].map((m) => [m[1], m[2]]));
const classId = Number(spec.match(/classId="(\d+)"/)[1]), asc = Number((spec.match(/ascendClassId="(\d+)"/) || [])[1] || 0), asc2 = Number((spec.match(/secondaryAscendClassId="(\d+)"/) || [])[1] || 0);
const alloc = new Set(nodes);
const out = { build: f, invalid: [], taken: [], candidates: [] };
// 1) allocated masteries valid?
for (const [n, e] of Object.entries(me)) {
  const node = S[n];
  const eff = node && node.me.find((x) => String(x.effect) === e);
  if (!node || !node.mastery || !eff) out.invalid.push({ node: n, effect: e, name: node ? node.name : "?" });
  else out.taken.push({ node: n, name: node.name, effect: e, stats: eff.stats });
}
for (const n of nodes) if (S[n] && S[n].mastery && !me[n]) out.invalid.push({ node: n, effect: null, name: S[n].name, why: "мастерство взято без эффекта" });
// 2) candidates: unallocated masteries adjacent to an allocated notable; effects not used elsewhere
const usedEff = new Set(Object.values(me));
const cands = Object.keys(S).filter((k) => S[k].mastery && !S[k].asc && !alloc.has(k) && (T[k] ? T[k].adj : S[k].adj).some((a) => alloc.has(a) && S[a] && S[a].notable));
const pob = await connect();
const g = (t, k) => Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
await pob.call("lua_load_build", { build_name: bn(f) });
const setupTxt = await pob.call("get_skill_setup", { main_only: false });
const clearG = (setupTxt.split("**Group ").slice(1).map((b) => ({ i: Number(b.match(/^(\d+)/)[1]), label: (b.match(/Label: ([^\n]+)/) || [, ""])[1].trim() })).find((x) => /^Clear/.test(x.label)) || {}).i;
const cfg = async () => { for (const [k, v] of [["enemyIsBoss", "None"], ["enemyLevel", Number(Ms)]]) await pob.call("set_config", { config_name: k, value: v }); };
const measure = async () => {
  await cfg();
  await pob.call("set_main_skill", { group_index: "main" });
  let t = ""; for (const x of ["CombinedDPS", "TotalEHP"]) t += await pob.call("export_full_stats", { filter: x });
  let c = 0;
  if (clearG) { await pob.call("set_main_skill", { group_index: clearG }); c = g(await pob.call("export_full_stats", { filter: "CombinedDPS" }), "CombinedDPS"); await pob.call("set_main_skill", { group_index: "main" }); }
  const dps = g(t, "CombinedDPS"), ehp = g(t, "TotalEHP");
  return { dps, clear: c, ehp, score: Math.sqrt(dps * (clearG ? c : dps)) * Math.sqrt(ehp) };
};
const setTree = (ns, mes) => pob.call("lua_set_tree", { nodes: ns.map(Number), classId, ascendClassId: asc, secondaryAscendClassId: asc2, masteryEffects: Object.fromEntries(Object.entries(mes).map(([a, b]) => [a, Number(b)])) });
const base = await measure();
// cheapest point: leaf whose removal loses least (lua_simulate removeNodes, main skill + EHP only: a lower bound of the point's value)
let cheapest = Infinity, cheapestName = "";
// nodes whose value PoB cannot see (chaos res / avoidance / flasks / leech / mana / attributes) are not "cheap"
const BLINDNODE = /Chaos Resistance|Avoid|Flask|Leech|Mana Regeneration|Mana Cost|Strength|Dexterity|Intelligence|Suppress|Movement Speed/;
for (const n of nodes.filter((n) => S[n] && !S[n].mastery && !S[n].asc && !S[n].keystone && !S[n].jewel && !BLINDNODE.test(S[n].stats.join(" ")))) {
  const deg = (T[n] ? T[n].adj : []).filter((a) => alloc.has(a) && !(S[a] || {}).mastery).length;
  if (deg !== 1) continue;
  const r = await pob.call("lua_simulate", { removeNodes: [Number(n)] });
  const m = r.match(/Combined DPS: ([\d,.]+) → ([\d,.]+)/), e = r.match(/Effective HP: ([\d,.]+) → ([\d,.]+)/);
  const d = m ? parsePobNumber(m[2]) : base.dps, eh = e ? parsePobNumber(e[2]) : base.ehp;
  if (!m || !e || !Number.isFinite(d) || !Number.isFinite(eh) || d < base.dps * 0.5 || eh < base.ehp * 0.5) continue; // cascade/invalid point cost
  const loss = 1 - Math.sqrt(d / base.dps) * Math.sqrt(eh / base.ehp);
  if (loss < cheapest) { cheapest = loss; cheapestName = S[n].name; }
}
out.cheapestPoint = { loss: cheapest, name: cheapestName };
const PoBBlind = /Flask|Leech|Immun|cannot be inflicted|Reflected|Avoid|Recover|Regenerat|Mana|while|Recently|on Kill|Charge/i;
for (const k of cands) {
  for (const e of S[k].me) {
    if (usedEff.has(String(e.effect))) continue;
    await setTree([...nodes, k], { ...me, [k]: e.effect });
    const m = await measure();
    const gain = m.score / base.score - 1;
    out.candidates.push({ node: k, name: S[k].name, effect: e.effect, stats: e.stats, gain, dps: m.dps / base.dps, clear: clearG ? m.clear / base.clear : 1, ehp: m.ehp / base.ehp, blind: PoBBlind.test(e.stats) });
  }
}
await setTree(nodes, me);
const chk = await measure();
out.restored = Math.abs(chk.score / base.score - 1) < 1e-6;
out.candidates.sort((a, b) => b.gain - a.gain);
fs.mkdirSync("audit", { recursive: true });
fs.writeFileSync(`audit/mastery_${f.replace(".xml", "")}.json`, JSON.stringify(out, null, 1));
const cheapText = Number.isFinite(cheapest) ? `−${(cheapest * 100).toFixed(2)}%` : "n/a (все прогоны каскадные или битые)";
console.log(`${f}: взято ${out.taken.length} мастерств, ошибочных ${out.invalid.length}${out.invalid.length ? " " + JSON.stringify(out.invalid) : ""}; самое дешёвое очко: ${cheapestName || "—"} (${cheapText})`);
for (const c of out.candidates.slice(0, 6)) console.log(`   ${c.gain > cheapest + 0.01 ? "ВЫГОДНЕЕ" : "        "} +${(c.gain * 100).toFixed(2)}% ${c.name} [${c.node}:${c.effect}] ${c.stats.slice(0, 90)} (DPS ×${c.dps.toFixed(3)}, клир ×${c.clear.toFixed(3)}, EHP ×${c.ehp.toFixed(3)})`);
const blind = out.candidates.filter((c) => c.blind && c.gain < 0.005).slice(0, 8);
if (blind.length) console.log(`   PoB не ценит (оценка в симуляциях): ${blind.map((c) => c.stats.slice(0, 60)).join(" | ")}`);
console.log(`   дерево восстановлено: ${out.restored}`);
pob.close(); process.exit(0);
