// Leveling gem choice for a stage: greedy supports for the main group from the gems the character can have at this point,
// then greedy auras/heralds/marks/curses for the utility group while unreserved mana still pays for the main skill.
//   node gem_opt.mjs <in.xml> <out.xml> <spec.json>
// spec: {skill, links (gems in the main group incl. skill), forced:[supports], pool:[supports], auraPool:[...], auraSlot}
// Gem levels follow the character level (stage.mjs gemLevel). Metric: ln(DPS x sustain) + 0.5 ln EHP.
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { flaskMana } from "../lib/flaskmana.mjs";
import { gemLevel } from "./stage.mjs";
import { bn } from "../lib/paths.mjs";
const [inF, outF, specF] = process.argv.slice(2);
const S = JSON.parse(fs.readFileSync((specF), "utf8"));
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(inF) });
const OOM = Number(process.env.OOM || 30);
const L = Number((fs.readFileSync((inF), "utf8").match(/<Build [^>]*level="(\d+)"/) || [])[1]);
const FLASK = process.env.NOFLASK ? 0 : flaskMana(L);
async function groupGems(g) {
  const s = await pob.call("get_skill_setup", { main_only: false });
  const blk = s.split(`**Group ${g}`)[1]?.split("**Group")[0] || "";
  return [...blk.matchAll(/^\s+\d+\. (.+?) \(/gm)].map((m) => m[1]);
}
async function setGroup(g, gems) {
  const cur = await groupGems(g);
  for (let i = cur.length; i >= 1; i--) await pob.call("remove_gem", { group_index: g, gem_index: i });
  for (const name of gems) {
    const r = await pob.call("add_gem", { group_index: g, gem_name: name, level: gemLevel(name, L), quality: 0 });
    if (/error|not found|unknown/i.test(r)) return `ERR ${name}: ${r.slice(0, 120)}`;
  }
  await pob.call("set_main_skill", { group_index: "main" });
  return "ok";
}
async function meas() {
  const f = (await pob.call("export_full_stats", { filter: "Mana" })) + (await pob.call("export_full_stats", { filter: "Life" })) + (await pob.call("export_full_stats", { filter: "DPS" })) + (await pob.call("export_full_stats", { filter: "EHP" }));
  const g = (k) => Number((f.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
  const mc = g("ManaPerSecondCost"), lc = g("LifePerSecondCost");
  const sus = Math.min(1, mc > 0 ? (g("ManaRegenRecovery") + g("ManaLeechGainRate")) / mc : 1, lc > 0 ? (g("LifeRegenRecovery") + g("LifeLeechGainRate")) / lc : 1);
  const comb = g("CombinedDPS"), tot = g("TotalDPS"), ehp = g("TotalEHP");
  const dps = process.env.FULLDOT ? comb : Math.min(comb, tot + 0.5 * Math.max(0, comb - tot));
  // seconds of non-stop use before the pool runs dry (campaign: mana flasks and kills refill between packs)
  const oomM = mc > 0 && sus < 1 ? (g("ManaUnreserved") + FLASK) / (mc - g("ManaRegenRecovery") - g("ManaLeechGainRate")) : Infinity;
  const oomL = lc > 0 && g("LifePerSecondCost") > g("LifeRegenRecovery") + g("LifeLeechGainRate") ? g("LifeUnreserved") / (lc - g("LifeRegenRecovery") - g("LifeLeechGainRate")) : Infinity;
  const oom = Math.min(oomM, oomL);
  const payable = g("ManaCostPayablePool") >= g("ManaCost") && g("ManaUnreserved") >= 0 && oom >= OOM;
  return { dps, ehp, sus, oom, payable, score: Math.log(Math.max(1, process.env.SUSTAIN ? dps * sus : dps)) + 0.5 * Math.log(Math.max(1, ehp)) };
}
const log = (t, m) => console.log(`${t.padEnd(70)} DPS ${Math.round(m.dps)} sus ${(m.sus * 100).toFixed(0)}% oom ${m.oom === Infinity ? "inf" : m.oom.toFixed(0) + "s"} EHP ${Math.round(m.ehp)}${m.payable ? "" : " UNPAYABLE"}`);
// joint greedy: each round tries every support (while links remain) and every utility gem (while slots remain)
let main = [S.skill, ...(S.forced || [])], aur = [];
const GI = 2;
await setGroup(1, main); await setGroup(GI, aur);
let cur = await meas(); log("base: " + main.join(", "), cur);
for (;;) {
  let best = null;
  if (main.length < S.links) for (const c of S.pool) {
    if (main.includes(c)) continue;
    const r = await setGroup(1, [...main, c]);
    if (r !== "ok") { console.log("  skip", c, r); continue; }
    const m = await meas();
    if (m.payable && (!best || m.score > best.m.score)) best = { kind: "s", c, m };
  }
  await setGroup(1, main);
  if (aur.length < (S.auraMax ?? 4)) for (const c of S.auraPool || []) {
    if (aur.includes(c)) continue;
    await setGroup(GI, [...aur, c]);
    const m = await meas();
    if (m.payable && (!best || m.score > best.m.score)) best = { kind: "a", c, m };
  }
  await setGroup(GI, aur);
  if (!best || best.m.score <= cur.score + 0.005) break;
  if (best.kind === "s") main.push(best.c); else aur.push(best.c);
  await setGroup(1, main); await setGroup(GI, aur);
  cur = best.m; log((best.kind === "s" ? "+ " : "+ util ") + best.c, cur);
}
cur = await meas(); log("FINAL main: " + main.join(", ") + " | util: " + aur.join(", "), cur);
fs.writeFileSync((outF.replace(/\.xml$/, ".gems.json")), JSON.stringify({ main, aur, cur }, null, 1));
console.log(await pob.call("lua_save_build", { build_name: bn(outF), overwrite: true }));
pob.close(); process.exit(0);
