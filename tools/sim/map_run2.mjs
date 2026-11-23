// Map run simulator v2 = map_run.mjs + element-aware packs + ailments on you + corrupted blood (ail_lib.mjs).
// Differences from v1: a pack is one damage type (A1 in ail_lib.mjs) and uses PoB's hits-to-die for THAT type (v1 used PoB's
// normal-monster config, which is physical only); ailments (shock, freeze, ignite, bleed, CB) are drawn per landed hit; life
// recovery is counted against the real pool (v1 compared life/s with EHP per hit). Immunities from flasks, masteries and the
// pantheon come from the build file and PANTHEON (PoB counts flasks as always on and does not parse "Prevent ... Reflected").
//   PANTHEON=TheBrineKing,Garukhan,up node map_run2.mjs <build.xml> <L> <final|stage> <out.json> [runs=200]
//   AIL=0 switches ailments off (element-aware hits only), for comparison.
// Everything else (route, packs, rares, boss, XP, death penalty, movement) as in map_run.mjs.
//
// Minions / totems / brands: the player's CombinedDPS is 0 (minions) or per-entity (totems, brands).
//   MINIONMAP=1  read MinionCombinedDPS / MinionAverageDamage / MinionSpeed instead of player stats.
//   MAPENT=N     number of simultaneously acting entities (ActiveMinionLimit / ActiveTotemLimit / ActiveBrandLimit).
// The damage of one entity stays per-entity for hits-to-kill (one minion's hit does not stack with another's);
// the total attack rate is multiplied by MAPENT in simulate(). Both values are recorded in the output JSON.
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { ailStats, immunities, encounterLoss, drawPack, stripFlaskAvoid, TYPES, hit0 } from "../lib/ail_lib.mjs";
import { bn } from "../lib/paths.mjs";
import { pickClearGroup, pickMoveGroup } from "../lib/groups.mjs";
const [f, Ls, mode, outF, runsS = "200"] = process.argv.slice(2);
const L0 = Number(Ls), RUNS = Number(runsS), V0 = 4.6, AIL = process.env.AIL !== "0";
const MINIONMAP = process.env.MINIONMAP === "1";
const ENT = Math.max(1, Number(process.env.MAPENT || 1));
const CHARLEVEL = process.env.CHARLEVEL ? Number(process.env.CHARLEVEL) : null;
const CHARLEVELS = process.env.CHARLEVELS ? process.env.CHARLEVELS.split(",").map(Number) : null;
const L = CHARLEVELS ? CHARLEVELS[0] : CHARLEVEL || L0;
const SPARK_HIT = Number(process.env.SPARK_HIT || 0.6); // chance that one Spark projectile finds a target in a pack
const SPARK_HITS = process.env.SPARK_HITS ? Number(process.env.SPARK_HITS) : null; // direct hits per cast (gap model, dense pack)
const [pMaj = "None", pMin = "None", pUp = ""] = (process.env.PANTHEON || "None,None").split(",");
const PAN = { major: pMaj, minor: pMin, upgraded: pUp === "up" };
const ip = (T, x, geo) => { for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [a, va] = T[i - 1], [b, vb] = T[i], t = (x - a) / (b - a); return geo ? va * Math.pow(vb / va, t) : va + (vb - va) * t; } return T[T.length - 1][1]; };
const LIFE = [[1, 15], [10, 55], [20, 152], [30, 359], [40, 783], [50, 1629], [60, 3279], [68, 5642], [70, 6449], [83, 15149], [90, 21000]];
const XP = [[10, 173], [13, 297], [20, 748], [23, 1013], [27, 1437], [30, 1812], [33, 2235], [37, 2873], [40, 3407], [45, 4415], [50, 5561], [57, 7413], [60, 8265], [62, 8781], [68, 10255], [70, 10720], [73, 11388], [74, 11601], [75, 11804], [76, 12004], [77, 12192], [78, 12377], [79, 12549], [80, 12712], [81, 12863], [82, 13006], [83, 13132], [84, 13250]];
const XPNEXT = [[12, 39878], [17, 112027], [22, 255366], [27, 512121], [33, 1064952], [38, 1841143], [45, 3723676], [50, 5957868], [57, 11142646], [62, 17127265], [68, 28261412], [73, 42460810], [80, 74132190], [85, 109524907], [88, 138033822], [90, 160890604], [92, 187372170], [94, 218041909]];
const MAG = [[1, 0.5], [10, 0.53], [20, 0.57], [30, 0.61], [40, 0.64], [50, 0.68], [60, 0.72], [68, 0.75], [100, 0.75]];
const RAR = [[1, 0.33], [10, 0.42], [20, 0.52], [30, 0.62], [40, 0.72], [50, 0.82], [60, 0.92], [68, 1.0], [100, 1.0]];
const xpPen = (M, Lc = L) => { const safe = 3 + Math.floor(Lc / 16), eff = Math.max(Math.abs(Lc - M) - safe, 0); return Math.pow((Lc + 5) / (Lc + 5 + Math.pow(eff, 2.5)), 1.5); };
const PREFIX = ["Armoured", "Hexproof", "Hexwarded", "Resistant", "Impervious", "Savage", "Burning", "Freezing", "Shocking", "Profane", "Fleet", "Impaling", "Conflagrating", "Empowered", "Overlord's"];
// audit 2026-11-20: "of Balance", "of Transience", "of Blinding" are not in PoB 2.68.1's map-mod list (no calculation; set_config
// rejected them silently). Kept in the pool; of Blinding -> conditionBlinded, of Transience -> flask "during effect" uptime x0.6.
const NOPOB = ["of Balance", "of Transience", "of Blinding"];
const SUFFIX = ["of Balance", "of Congealment", "of Drought", "of Exposure", "of Impotence", "of Insulation", "of Miring", "of Rust", "of Smothering", "of Stasis", "of Toughness", "of Fatigue", "of Transience", "of Doubt", "of Imprecision", "of Blinding", "of Venom", "of Deadliness"];
const LIFEMODS = { Fecund: 1.45, Unwavering: 1.27, Buffered: 1.45 };
const CURSES = { "Enfeeblement": "playerCursedWithEnfeeble", "Elemental Weakness": "playerCursedWithElementalWeakness", "Temporal Chains": "playerCursedWithTemporalChains", "Vulnerability": "playerCursedWithVulnerability" };
const ALLPRE = [...PREFIX, ...Object.keys(LIFEMODS)], ALLSUF = [...SUFFIX, ...Object.keys(CURSES).map((c) => "of " + c)];
let seed = Number(process.env.SEED || 12345); const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
function combo(k) {
  const nP = Math.min(4, Math.ceil(k / 2)), nS = Math.min(4, k - nP), pick = (arr, n) => { const a = [...arr], o = []; while (o.length < n) o.push(a.splice(Math.floor(rnd() * a.length), 1)[0]); return o; };
  return [...pick(ALLPRE, nP), ...pick(ALLSUF, nS)].sort();
}
const LADDER = process.env.MAPLEVELS
  ? process.env.MAPLEVELS.split(",").map(Number).flatMap((M, i) => (process.env.MAPMODS ? process.env.MAPMODS.split(",").map(Number) : [0, 2, 4]).map((k) => [`T${i + 1}`, M, k]))
  : mode === "final"
  ? [["T11", 78, 0], ["T16", 83, 0], ["T16", 83, 2], ["T16", 83, 4], ["T16", 83, 6], ["T16", 83, 8]]
  : [0, 3, 5, 8].flatMap((o) => [0, 2, 4].map((k) => [`+${o}`, L + o, k]));
const COMBOS = Number(process.env.COMBOS || (mode === "final" ? 14 : 6));
const modTier = mode === "final" ? "HIGH" : L < 45 ? "LOW" : L < 68 ? "MED" : "HIGH";
const curseLvl = modTier === "HIGH" ? 15 : modTier === "MED" ? 10 : 5;
// For an explicit T1..T16 ladder the map-mod tier follows the MAP level, not the character level.
const tierFor = (M) => (process.env.MAPLEVELS ? (M <= 71 ? "LOW" : M <= 76 ? "MED" : "HIGH") : modTier);
const curseFor = (M) => (process.env.MAPLEVELS ? (tierFor(M) === "HIGH" ? 15 : tierFor(M) === "MED" ? 10 : 5) : curseLvl);
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(f) });
if (CHARLEVEL && !CHARLEVELS) {
  const r = await pob.call("set_character_level", { level: CHARLEVEL });
  console.log(`character level -> ${CHARLEVEL}: ${String(r).split("\n")[0]}`);
}
const xml = fs.readFileSync(f, "utf8");
const IM = immunities(xml, { pantheon: PAN });
const setup = await pob.call("get_skill_setup", { main_only: false });
const groups = setup.split("**Group ").slice(1).map((b) => ({ i: Number(b.match(/^(\d+)/)[1]), label: (b.match(/Label: ([^\n]+)/) || [, ""])[1].trim(), gems: [...b.matchAll(/^\s+\d+\. (.+?) \(/gm)].map((m) => m[1]) }));
const mainIdx = Number((fs.readFileSync(f, "utf8").match(/<Build [^>]*mainSocketGroup="(\d+)"/) || [, 1])[1]);
const clearG = pickClearGroup(groups, mainIdx).i; // label Clear, else an offensive non-main group, else main
const moveG = pickMoveGroup(groups);
const clearSkill = (groups.find((g) => g.i === clearG) || groups[0]).gems[0];
const g = (t, k) => Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
// lua_get_stats prints "Key: value" (and may include a JSON block); accept both separators.
const h = (t, k) => Number((t.match(new RegExp(`"?${k}"?: (-?[\\d.e+]+)`)) || [])[1] ?? 0);
async function read(filters) { let t = ""; for (const x of filters) t += await pob.call("export_full_stats", { filter: x }); return t; }
// One batch_modify = one PoB recalc for all five damage types (set_config per key would recalc five times).
async function setEnemyBatch(M, mode, only) {
  const k = Number(process.env.HITK || 1);
  const hb = Math.round(hit0(M) * k), b = Math.round(hit0(M) * (4 / 4.4) * k);
  const cfg = {};
  for (const t of TYPES) cfg[`enemy${t}Damage`] = only ? (t === only ? hb : 0) : mode === "boss" ? (t === "Chaos" ? Math.round(b / 2.5) : b) : t === "Physical" ? hb : 0;
  const r = await pob.call("batch_modify", { changes: [{ type: "set_config", config: cfg }] });
  if (/error|fail|rejected|not recognised|unknown/i.test(String(r))) {
    for (const [key, v] of Object.entries(cfg)) await pob.call("set_config", { config_name: key, value: v });
  }
}
async function measureTypesFast(M) {
  const H = {}, N = {};
  for (const t of TYPES) {
    await setEnemyBatch(M, "normal", t);
    const x = await read(["NumberOf"]);
    H[t] = g(x, "TotalNumberOfHits"); N[t] = g(x, "NumberOfDamagingHits");
  }
  await setEnemyBatch(M, "normal");
  return { H, N };
}
async function setMapConfig(cfg) {
  const r = await pob.call("batch_modify", { changes: [{ type: "set_config", config: cfg }] });
  if (/error|fail|rejected|not recognised|unknown/i.test(String(r))) {
    for (const [k, v] of Object.entries(cfg)) await pob.call("set_config", { config_name: k, value: v });
  }
}
async function evalCombo(M, mods) {
  const cfg = { enemyIsBoss: "None", enemyLevel: M, multiplierMapModTier: tierFor(M) };
  const pre = mods.filter((m) => PREFIX.includes(m)), suf = mods.filter((m) => SUFFIX.includes(m) && !NOPOB.includes(m));
  cfg.conditionBlinded = mods.includes("of Blinding");
  for (let i = 1; i <= 4; i++) { cfg[`MapPrefix${i}`] = pre[i - 1] || "NONE"; cfg[`MapSuffix${i}`] = suf[i - 1] || "NONE"; }
  for (const [c, v] of Object.entries(CURSES)) cfg[v] = mods.includes("of " + c) ? curseFor(M) : 0;
  await setMapConfig(cfg);
  await setEnemyBatch(M, "normal");
  await pob.call("set_main_skill", { group_index: "main" });
  const main = await read(["DPS", "ManaCost", "ManaUnreserved"]);
  const mainPayable = g(main, "ManaCost") <= g(main, "ManaUnreserved"); // audit 2026-11-20: a cast must be payable at all
  // Minion offence comes from the minion output, not the player's CombinedDPS (which is 0).
  const minionOff = async () => {
    if (!MINIONMAP) return { dps: 0, avg: 0, rate: 0 };
    const off = await pob.call("lua_get_stats", { category: "offense" });
    return { dps: h(off, "MinionCombinedDPS"), avg: h(off, "MinionAverageDamage"), rate: h(off, "MinionSpeed") };
  };
  const mOff = await minionOff();
  const def = await read(["NumberOf", "EHP", "Life", "Speed"]);
  const ty = await measureTypesFast(M);
  const st = stripFlaskAvoid(await ailStats(pob), IM);
  await pob.call("set_main_skill", { group_index: clearG });
  const cl = await read(["Average", "Speed", "Chain", "Projectile", "Pierce", "AreaOfEffect", "Mana", "Leech"]);
  const clearIsMain = clearG === mainIdx;
  let leap = 0;
  if (moveG && moveG.gems.includes("Leap Slam")) { await pob.call("set_main_skill", { group_index: moveG.i }); leap = g(await read(["Speed"]), "Speed"); }
  await setMapConfig({ enemyIsBoss: "Boss" });
  await setEnemyBatch(M, "boss");
  await pob.call("set_main_skill", { group_index: "main" });
  const boss = await read(["DPS", "NumberOf"]);
  const mBoss = await minionOff();
  await setMapConfig({ enemyIsBoss: "None" });
  await setEnemyBatch(M, "normal");
  return {
    dps: mainPayable ? (MINIONMAP ? mOff.dps : g(main, "CombinedDPS")) * ENT : 0, dpsBoss: mainPayable ? (MINIONMAP ? mBoss.dps : g(boss, "CombinedDPS")) * ENT : 0, Hphys: g(def, "TotalNumberOfHits"), Hb: g(boss, "TotalNumberOfHits"), Nb: g(boss, "NumberOfDamagingHits"), ehp: g(def, "TotalEHP"),
    rec: g(def, "LifeRegenRecovery") + g(cl, "LifeLeechGainRate"), ms: g(def, "EffectiveMovementSpeedMod"), leap,
    cHit: MINIONMAP && clearIsMain ? mOff.avg : g(cl, "AverageHit") || g(cl, "AverageDamage"), cRate: MINIONMAP && clearIsMain ? mOff.rate : g(cl, "HitSpeed") || g(cl, "Speed"), proj: g(cl, "ProjectileCount"), chain: g(cl, "ChainMax"),
    pierce: g(cl, "PierceCount"), radius: g(cl, "AreaOfEffectRadiusMetres"), ent: (MINIONMAP || ENT > 1) && clearIsMain ? ENT : 1,
    manaOk: g(cl, "ManaCost") <= g(cl, "ManaUnreserved") && (g(cl, "ManaPerSecondCost") <= g(cl, "ManaRegenRecovery") + g(cl, "ManaLeechGainRate") + 1 || g(cl, "ManaUnreserved") > 400),
    ty, st,
  };
}
function targets(n, e) {
  const sk = clearSkill;
  let tg;
  if (/Storm Brand/.test(sk)) tg = 3;
  else if (sk === "Crackling Lance") tg = 4;
  else if (/Ball Lightning of Orbiting/.test(sk)) tg = n * Math.min(1, (e.radius || 2.0) ** 2 / 9);
  else if (sk === "Spark of the Nova") tg = SPARK_HITS != null ? SPARK_HITS : SPARK_HIT * Math.max(1, e.proj) * (1 + e.chain);
  else if (e.proj > 0) tg = (e.proj + Math.min(e.pierce, 3)) * (1 + e.chain) * (sk === "Spark" ? 0.5 : 1);
  else if (e.chain > 0) tg = 1 + e.chain;
  else if (e.radius > 0) tg = n * Math.min(1, e.radius ** 2 / 9) * (/Tendrils/.test(sk) ? 0.5 : 1);
  else tg = 1;
  return Math.max(1, Math.min(n, tg));
}
const NOAIL = { during: {}, reactive: {}, cb: true, reflect: { Physical: 0, Elemental: 0 }, shockEff: 0, igniteDur: 0, bleedMove: 0, dotTaken: 0, freezeImmune: true };
function simulate(M, mods, e, Lc = L) {
  const lifeMult = mods.reduce((a, m) => a * (LIFEMODS[m] || 1), 1), fleet = mods.includes("Fleet") ? 1.25 : 1;
  const packSize = 1 + 0.04 * mods.length;
  const white = ip(LIFE, M, true) * lifeMult, magic = white * (1 + ip(MAG, M)), rare = white * (1 + ip(RAR, M)) * 1.5;
  const boss = 30 * rare * (mods.includes("Titan's") ? 1.35 : 1);
  const walk = V0 * e.ms, vCharge = V0 * (e.ms + 1.0) * 0.8, vLeap = 6 * e.leap * 0.9;
  const shield = moveG && moveG.gems.includes("Shield Charge");
  const v = Math.max(walk, shield ? vCharge : 0, vLeap) + (moveG ? 5 / 3 : 0);
  const n = Math.round(8 * packSize), hk = Math.max(1, Math.ceil(magic / Math.max(e.cHit, 1)));
  const tPack = hk * Math.ceil(n / targets(n, e)) / Math.max(e.cRate * (e.manaOk ? 1 : 0.4) * (e.ent || 1), 0.01) + 0.3;
  const tRare = rare / Math.max(e.dps, 1) + 0.5, tBoss = boss / Math.max(e.dpsBoss, 1) + 3;
  // Death-free clear time: same path and pack model, no +30 s death tax. Pure clear speed, for the report.
  const tClear = (1600 / v + 70 * tPack + 12 * (tRare + tPack * 0.5) + tBoss + 5) / 60;
  const recFrac = (t) => 0.5 * e.rec * t / Math.max(e.st.pool, 1);
  const xpN = ip(XP, M, true) * xpPen(M, Lc), xpNext = ip(XPNEXT, Lc, true);
  const im = AIL ? IM : NOAIL;
  const cause = {};
  const encounter = (lam, t, w, pack) => {
    let k = 0, p = Math.exp(-lam), u = rnd(), s = p; while (u > s && k < 400) { k++; p *= lam / k; s += p; }
    const r = encounterLoss(e.st, e.ty, im, k, w, t, { M, mods, boss: pack.type === "Boss", Hb: e.Hb, Nb: e.Nb, ...pack }, rnd);
    const dead = r.loss - recFrac(t) >= 1;
    if (dead) { const key = pack.type + (r.tags.size ? "+" + [...r.tags].join("+") : ""); cause[key] = (cause[key] || 0) + 1; }
    return dead;
  };
  let sum = { xp: 0, time: 0, deaths: 0, fail: 0 };
  for (let r = 0; r < RUNS; r++) {
    let time = 1600 / v, xp = 0, deaths = 0, over = false;
    const enc = [];
    for (let i = 0; i < 70; i++) enc.push("p"); for (let i = 0; i < 12; i++) enc.push("r");
    for (const x of enc) {
      if (over) break;
      const pack = drawPack(rnd);
      if (x === "p") { time += tPack; if (encounter(3 * (tPack + 0.5) / 1.5 * fleet, tPack, 1, pack)) { deaths++; time += 30; } else xp += n * 0.75 * xpN + n * 0.25 * 2 * xpN; }
      else { const t = tRare + tPack * 0.5; time += t; if (encounter((t + 1) / 1.2 * fleet, t, 1.5, pack)) { deaths++; time += 30; } else xp += (5 + 4) * xpN; }
      if (deaths >= 6) over = true;
    }
    if (!over) { time += tBoss + 5; let bd = false; while (encounter(tBoss / 2 * 0.5 * fleet, tBoss, 1, { type: "Boss", cbPack: rnd() < 0.05 })) { deaths++; time += 30 + tBoss * 0.5; if (deaths >= 6) { bd = true; break; } } if (!bd) xp += 25 * xpN; }
    const net = xp - deaths * 0.15 * xpNext;
    sum.xp += net; sum.time += time; sum.deaths += deaths; sum.fail += deaths >= 6 ? 1 : 0;
  }
  return { xpMin: sum.xp / (sum.time / 60), mapMin: sum.time / RUNS / 60, deaths: sum.deaths / RUNS, fail: sum.fail / RUNS, tPack, tRare, tBoss, tClear, hk, v, cause };
}
const out = { build: f, L, charLevels: CHARLEVELS, mode, clearSkill, pantheon: PAN, ail: AIL, minionMap: MINIONMAP, entities: ENT, immunities: IM, steps: [] };
let first = true, stepIdx = 0;
for (const [name, M, k] of LADDER) {
  const Lc = CHARLEVELS ? (CHARLEVELS[stepIdx] ?? M) : L;
  stepIdx++;
  if (CHARLEVELS) {
    const r = await pob.call("set_character_level", { level: Lc });
    if (stepIdx === 1) console.log(`character level -> ${Lc}: ${String(r).split("\n")[0]}`);
  }
  const combos = k === 0 ? [[]] : Array.from({ length: COMBOS }, () => combo(k));
  const res = [];
  for (const mods of combos) {
    const e = await evalCombo(M, mods);
    if (first) { first = false; out.typesAtStart = { H: e.ty.H, N: e.ty.N, Hb: e.Hb, st: e.st }; console.log(`${f} M${M}: ударов до смерти по типам ${Object.entries(e.ty.H).map(([t, h]) => t + " " + h.toFixed(1)).join(", ")} | босс ${e.Hb.toFixed(1)} | пул ${Math.round(e.st.pool)}, жизнь ${Math.round(e.st.life)} | избегание: заморозка ${Math.round(e.st.avoidFreeze * 100)}%, шок ${Math.round(e.st.avoidShock * 100)}%, поджог ${Math.round(e.st.avoidIgnite * 100)}%, кровь ${Math.round(e.st.avoidBleed * 100)}%`); }
    res.push({ mods, e: { H: e.ty.H, Hb: e.Hb, dps: e.dps }, ...simulate(M, mods, e, Lc) });
  }
  const avg = (key) => res.reduce((a, r) => a + r[key], 0) / res.length;
  const worst = res.reduce((a, r) => (r.deaths > a.deaths ? r : a), res[0]);
  const cause = {}; for (const r of res) for (const [c, v] of Object.entries(r.cause)) cause[c] = (cause[c] || 0) + v / RUNS / res.length;
  const step = { name, M, k, Lc, xpMin: avg("xpMin"), mapMin: avg("mapMin"), tClear: avg("tClear"), deaths: avg("deaths"), fail: avg("fail"), cause, worst: { mods: worst.mods, deaths: worst.deaths }, res };
  out.steps.push(step);
  const top = Object.entries(cause).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([c, v]) => `${c} ${v.toFixed(2)}`).join(", ");
  console.log(`${f} ${name.padEnd(4)} M${M} mods ${k}: ${(step.xpMin / 1e6).toFixed(2)}M XP/мин нетто, карта ${step.mapMin.toFixed(1)} мин (чисто ${step.tClear.toFixed(1)}), смертей ${step.deaths.toFixed(2)}/карту, провал ${(step.fail * 100).toFixed(0)}% | причины: ${top || "—"} | худшее: ${worst.mods.join(", ") || "—"} (${worst.deaths.toFixed(2)})`);
}
fs.writeFileSync(outF, JSON.stringify(out, null, 1));
pob.close(); process.exit(0);
