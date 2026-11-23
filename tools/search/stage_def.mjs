// Greedy defensive levers for a leveling stage (or any build) when damage is overkill: item swaps (cheap life + resistance rares instead of
// uniques), aura swaps, enabling a group with new gems, one utility flask. Metric (monsters level M, default build level + 5):
//   S = sum over pack damage types MIX[t] * ln(hits to die of type t)  +  0.5 * ln(hits to die vs the act boss)      (ail_lib.mjs model)
// A lever must not make any damage type, the boss or PoB's default hit (campaign_sim2 calibration) worse by more than 2% (no trade-offs).
// A flask lever counts with its uptime (UPTIME, default 0.6 in the campaign: S = u*S_on + (1-u)*S_off; PoB counts flasks as always on).
// Constraints (a lever that breaks one is skipped): main-skill DPS >= DPSMIN x start (default 0.5: campaign damage is overkill), the clear
// link still kills a magic monster of level M in as many hits as before (+CLEARMAX), every cast payable (ManaCost <= ManaUnreserved), attributes met.
//   DPSMIN=0.5 UPTIME=0.6 node ../../tools/search/stage_def.mjs <in.xml> <out.xml> <levers.json> [M]
// levers.json: [{name, item: {slot, text}} | {name, replace: {label, gems: [..]}} | {name, enable: {label, gems: [..]}} | {name, flask: {slot, text}}]
// Gem levels for replaced / enabled groups: the highest level the character level allows (leveling/stage.mjs gemLevel).
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
import { setEnemy, measureTypes, MIX, TYPES, hit0 } from "../lib/ail_lib.mjs";
import { gemLevel } from "../leveling/stage.mjs";
const [inF, outF, levF, Ms] = process.argv.slice(2);
const LEV = JSON.parse(fs.readFileSync(levF, "utf8"));
const L = Number(fs.readFileSync(inF, "utf8").match(/<Build [^>]*level="(\d+)"/)[1]);
const M = Number(Ms || Math.min(L + 5, 84));
const DPSMIN = Number(process.env.DPSMIN || 0.5), UP = Number(process.env.UPTIME || 0.6), CLEARMAX = Number(process.env.CLEARMAX || 0); // CLEARMAX: extra clear hits per magic monster allowed
const LIFE = [[1, 15], [10, 55], [20, 152], [30, 359], [40, 783], [50, 1629], [60, 3279], [68, 5642], [70, 6449], [83, 15149]];
const MAG = [[1, 0.5], [10, 0.53], [20, 0.57], [30, 0.61], [40, 0.64], [50, 0.68], [60, 0.72], [68, 0.75], [100, 0.75]];
const ip = (T, x, geo) => { for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [a, va] = T[i - 1], [b, vb] = T[i], t = (x - a) / (b - a); return geo ? va * Math.pow(vb / va, t) : va + (vb - va) * t; } return T[T.length - 1][1]; };
const magic = ip(LIFE, M, true) * (1 + ip(MAG, M));
const pob = await connect();
const g = (t, k) => { const m = t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)); return m ? Number(m[1]) : 0; };
const read = async (fl) => { let t = ""; for (const x of fl) t += await pob.call("export_full_stats", { filter: x }); return t; };
const TMP = `_sd_${outF.split("/").pop().replace(/\.xml$/, "")}`;
const groupsOf = async () => (await pob.call("get_skill_setup", { main_only: false })).split("**Group ").slice(1).map((b) => ({ i: Number(b.match(/^(\d+)/)[1]), label: (b.match(/Label: ([^\n]+)/) || [, ""])[1].trim(), n: [...b.matchAll(/^\s+\d+\. /gm)].length }));
async function measure(file) {
  await pob.call("lua_load_build", { build_name: bn(file) });
  for (const [k, v] of [["enemyIsBoss", "None"], ["enemyLevel", M], ["resistancePenalty", L >= 45 ? -30 : 0]]) await pob.call("set_config", { config_name: k, value: v });
  await pob.call("set_main_skill", { group_index: "main" });
  const tnhDef = g(await read(["TotalNumberOfHits"]), "TotalNumberOfHits"); // PoB's default enemy hit: what campaign_sim2 is calibrated on
  await setEnemy(pob, M, "normal");
  const t = await read(["CombinedDPS", "ManaCost", "ManaUnreserved", "Str", "Dex", "Int"]);
  const gr = await groupsOf(), clear = gr.find((x) => /^Clear/.test(x.label));
  let cHit = 0, cPay = true;
  if (clear) { await pob.call("set_main_skill", { group_index: clear.i }); const c = await read(["Average", "ManaCost", "ManaUnreserved"]); cHit = g(c, "AverageHit") || g(c, "AverageDamage"); cPay = g(c, "ManaCost") <= g(c, "ManaUnreserved"); await pob.call("set_main_skill", { group_index: "main" }); }
  const ty = await measureTypes(pob, M);
  await pob.call("set_config", { config_name: "enemyIsBoss", value: "Boss" }); await setEnemy(pob, M, "boss");
  const hb = g(await read(["TotalNumberOfHits"]), "TotalNumberOfHits");
  await pob.call("set_config", { config_name: "enemyIsBoss", value: "None" }); await setEnemy(pob, M, "normal");
  const S = TYPES.reduce((a, x) => a + MIX[x] * Math.log(Math.max(ty.H[x], 0.01)), 0) + 0.5 * Math.log(Math.max(hb, 0.01));
  const attrOk = ["Str", "Dex", "Int"].every((a) => g(t, a) >= g(t, "Req" + a));
  return { S, H: ty.H, hb, tnhDef, dps: g(t, "CombinedDPS"), pay: g(t, "ManaCost") <= g(t, "ManaUnreserved") && cPay, hk: cHit > 0 ? Math.ceil(magic / cHit) : 99, attrOk };
}
async function apply(base, lev, outName) {
  await pob.call("lua_load_build", { build_name: bn(base) });
  if (lev.item) await pob.call("add_item", { item_text: lev.item.text, slot_name: lev.item.slot });
  if (lev.flask) { await pob.call("add_item", { item_text: lev.flask.text, slot_name: lev.flask.slot }); await pob.call("toggle_flask", { flask_number: Number(lev.flask.slot.split(" ")[1]), active: true }); }
  const spec = lev.replace || lev.enable;
  if (spec) {
    const gr = (await groupsOf()).find((x) => x.label === spec.label);
    if (!gr) return false;
    if (lev.enable) await pob.call("toggle_socket_group", { group_index: gr.i, enabled: true });
    for (let k = gr.n; k >= 1; k--) await pob.call("remove_gem", { group_index: gr.i, gem_index: k });
    for (const gm of spec.gems) await pob.call("add_gem", { group_index: gr.i, gem_name: gm, level: gemLevel(gm, L), quality: 0 });
  }
  await pob.call("set_main_skill", { group_index: "main" });
  await pob.call("lua_save_build", { build_name: bn(outName), overwrite: true });
  return true;
}
// flasks: PoB keeps an active flask on; measure the same state with the flask off by not adding it -> S_off = the base state
fs.copyFileSync(inF, `${TMP}_acc.xml`);
let cur = await measure(`${TMP}_acc.xml`);
const start = { ...cur }, used = new Set(), slots = new Set(), log = [];
const fmt = (m) => `S ${m.S.toFixed(3)} | ${TYPES.map((x) => `${x[0]}${m.H[x].toFixed(1)}`).join(" ")} босс ${m.hb.toFixed(1)} PoB-удар ${m.tnhDef.toFixed(1)} | DPS ${Math.round(m.dps)} | клир ${m.hk} уд.`;
console.log(`${inF} L${L} M${M} старт: ${fmt(cur)}`);
// phase 1: items and gems; phase 2: one utility flask last (its uptime blend needs the final flask-off state)
for (const phase of [1, 2]) for (;;) {
  let best = null;
  for (const lev of LEV) {
    if (used.has(lev.name) || (phase === 1) === !!lev.flask) continue;
    const slot = lev.item ? lev.item.slot : lev.flask ? lev.flask.slot : lev.replace ? "g:" + lev.replace.label : "g:" + lev.enable.label;
    if (slots.has(slot)) continue;
    if (!(await apply(`${TMP}_acc.xml`, lev, `${TMP}_try.xml`))) continue;
    const m = await measure(`${TMP}_try.xml`);
    const S = lev.flask ? UP * m.S + (1 - UP) * cur.S : m.S;
    // no trade-offs between damage types: every type and PoB's default hit must not get worse (TRADEOFF=1 allows them)
    const worse = !process.env.TRADEOFF && (TYPES.some((x) => m.H[x] < 0.98 * cur.H[x]) || m.tnhDef < 0.98 * cur.tnhDef || m.hb < 0.98 * cur.hb);
    const why = m.dps < DPSMIN * start.dps ? "урон" : m.hk > start.hk + CLEARMAX ? "клир" : !m.pay ? "мана" : !m.attrOk ? "атрибуты" : worse ? "размен типов" : "";
    if (process.env.VERBOSE) console.log(`   ? ${lev.name.padEnd(36)} dS ${(S - cur.S).toFixed(3)} DPS ×${(m.dps / cur.dps).toFixed(2)} ${why}`);
    if (why) continue;
    if (!best || S - cur.S > best.gain) best = { lev, m, gain: S - cur.S, slot, S };
  }
  if (!best || best.gain < 0.01) break;
  await apply(`${TMP}_acc.xml`, best.lev, `${TMP}_acc.xml`);
  used.add(best.lev.name); slots.add(best.slot);
  cur = { ...best.m, S: best.S };
  log.push({ name: best.lev.name, gain: best.gain, H: best.m.H, hb: best.m.hb, dps: best.m.dps });
  console.log(`+ ${best.lev.name.padEnd(36)} dS +${best.gain.toFixed(3)} → ${fmt(best.m)}`);
  if (phase === 2) break; // one flask
}
fs.copyFileSync(`${TMP}_acc.xml`, outF);
for (const x of [`${TMP}_acc.xml`, `${TMP}_try.xml`]) if (fs.existsSync(x)) fs.unlinkSync(x);
fs.writeFileSync(outF.replace(/\.xml$/, ".def.json"), JSON.stringify({ start, end: cur, log }, null, 1));
console.log(`итог ${outF}: S ${start.S.toFixed(3)} → ${cur.S.toFixed(3)}, удары ×${Math.exp(cur.S - start.S).toFixed(2)} (геом.), DPS ×${(cur.dps / start.dps).toFixed(2)}`);
pob.close(); process.exit(0);
