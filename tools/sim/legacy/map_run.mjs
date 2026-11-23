// УСТАРЕЛО (аудит 2026-11-20 против PoB 2.68.1): использовать map_run2.mjs. Известные расхождения этой версии:
//  - удар обычного монстра в PoB только физический (ConfigOptions.lua:2121) — стихии, хаос и сопротивления не видны;
//  - заглушка урона врага через MCP не пересчитывается при смене enemyLevel (удар уровня персонажа, а не зоны);
//  - не проверяется, что один каст вообще оплачивается (ManaCost <= ManaUnreserved; The Covenant: мана И жизнь);
//  - map_run: суффиксы "of Balance", "of Transience", "of Blinding" PoB не принимает (set_config их тихо отклонял).
// Map run simulator with a difficulty ladder (user's spec): an open "Dunes"-like map full of monsters with map modifiers,
// cleared with the build's clear link (packs) and main skill (rares, boss); Monte Carlo deaths; metric = net XP per minute,
// a death costs 15% of the XP needed for the next level (+30 s, at most 6 portals).
//   node map_run.mjs <build.xml> <L> <final|stage> <out.json> [runs=200]
//
// PoB, per difficulty (monster level, map mods via the config's MapPrefix/MapSuffix + "Map Tier", player curses):
//   main skill DPS (normal / Boss config), clear link hit, rate, projectiles, chains, radius, mana; hits to die TotalNumberOfHits
//   (raw hits incl. avoidance; normal / Boss), EHP, life recovery (regen + leech; Smothering/Stasis/Congealment applied by PoB),
//   run speed, damage by type of your hits and max hit you take by type (reflect).
// Applied here (PoB does not): more monster life (Fecund, Unwavering, Buffered as extra ES, Titan's for the boss), Fleet attack speed.
// ASSUMPTIONS: route 1600 m; 70 packs of 6 normal + 2 magic (pack size +4% per map mod), 12 rares with 4 escorts, 1 boss
// (life = 30 rares; you are exposed for 3 s + kill time, phases add 5 s of map time; you dodge half of its attacks); 3 monsters attack you at once every 1.5 s, a rare every 1.2 s with x1.5
// damage, the boss every 2 s; hits vary +-20%, monsters crit 5% x1.5 (Deadliness 20% x1.85); half of your life recovery counts inside a
// fight; XP: magic x2, rare x5, boss x25 of a normal monster; base run speed 4.6 m/s, movement skill as in zone_sim.mjs.
// Reflect (Punishing, Mirrored) is not drawn at random: it is tested on its own (instant death if reflected hit > max hit taken).
import fs from "node:fs";
import { connect } from "../../lib/pobmcp.mjs";
import { bn } from "../../lib/paths.mjs";
const [f, Ls, mode, outF, runsS = "200"] = process.argv.slice(2);
const L = Number(Ls), RUNS = Number(runsS), V0 = 4.6;
const ip = (T, x, geo) => { for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [a, va] = T[i - 1], [b, vb] = T[i], t = (x - a) / (b - a); return geo ? va * Math.pow(vb / va, t) : va + (vb - va) * t; } return T[T.length - 1][1]; };
const LIFE = [[1, 15], [10, 55], [20, 152], [30, 359], [40, 783], [50, 1629], [60, 3279], [68, 5642], [70, 6449], [83, 15149], [90, 21000]];
const XP = [[10, 173], [13, 297], [20, 748], [23, 1013], [27, 1437], [30, 1812], [33, 2235], [37, 2873], [40, 3407], [45, 4415], [50, 5561], [57, 7413], [60, 8265], [62, 8781], [68, 10255], [70, 10720], [73, 11388], [74, 11601], [75, 11804], [76, 12004], [77, 12192], [78, 12377], [79, 12549], [80, 12712], [81, 12863], [82, 13006], [83, 13132], [84, 13250]];
const XPNEXT = [[12, 39878], [17, 112027], [22, 255366], [27, 512121], [33, 1064952], [38, 1841143], [45, 3723676], [50, 5957868], [57, 11142646], [62, 17127265], [68, 28261412], [73, 42460810], [80, 74132190], [85, 109524907], [88, 138033822], [90, 160890604], [92, 187372170], [94, 218041909]];
const MAG = [[1, 0.5], [10, 0.53], [20, 0.57], [30, 0.61], [40, 0.64], [50, 0.68], [60, 0.72], [68, 0.75], [100, 0.75]];
const RAR = [[1, 0.33], [10, 0.42], [20, 0.52], [30, 0.62], [40, 0.72], [50, 0.82], [60, 0.92], [68, 1.0], [100, 1.0]];
const xpPen = (M) => { const safe = 3 + Math.floor(L / 16), eff = Math.max(Math.abs(L - M) - safe, 0); return Math.pow((L + 5) / (L + 5 + Math.pow(eff, 2.5)), 1.5); };
// map mod pool (PoB config names); curses are player debuffs set through playerCursedWith*
const PREFIX = ["Armoured", "Hexproof", "Hexwarded", "Resistant", "Impervious", "Savage", "Burning", "Freezing", "Shocking", "Profane", "Fleet", "Impaling", "Conflagrating", "Empowered", "Overlord's"];
const SUFFIX = ["of Balance", "of Congealment", "of Drought", "of Exposure", "of Impotence", "of Insulation", "of Miring", "of Rust", "of Smothering", "of Stasis", "of Toughness", "of Fatigue", "of Transience", "of Doubt", "of Imprecision", "of Blinding", "of Venom", "of Deadliness"];
const LIFEMODS = { Fecund: 1.45, Unwavering: 1.27, Buffered: 1.45 };
const CURSES = { "Enfeeblement": "playerCursedWithEnfeeble", "Elemental Weakness": "playerCursedWithElementalWeakness", "Temporal Chains": "playerCursedWithTemporalChains", "Vulnerability": "playerCursedWithVulnerability" };
const ALLPRE = [...PREFIX, ...Object.keys(LIFEMODS)], ALLSUF = [...SUFFIX, ...Object.keys(CURSES).map((c) => "of " + c)];
let seed = 12345; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
function combo(k) { // up to 4 prefixes and 4 suffixes, distinct
  const nP = Math.min(4, Math.ceil(k / 2)), nS = Math.min(4, k - nP), pick = (arr, n) => { const a = [...arr], o = []; while (o.length < n) o.push(a.splice(Math.floor(rnd() * a.length), 1)[0]); return o; };
  return [...pick(ALLPRE, nP), ...pick(ALLSUF, nS)].sort();
}
const LADDER = mode === "final"
  ? [["T11", 78, 0], ["T16", 83, 0], ["T16", 83, 2], ["T16", 83, 4], ["T16", 83, 6], ["T16", 83, 8]]
  : [0, 3, 5, 8].flatMap((o) => [0, 2, 4].map((k) => [`+${o}`, L + o, k]));
const COMBOS = mode === "final" ? 14 : 6;
const modTier = mode === "final" ? "HIGH" : L < 45 ? "LOW" : L < 68 ? "MED" : "HIGH";
const curseLvl = modTier === "HIGH" ? 15 : modTier === "MED" ? 10 : 5;
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(f) });
const setup = await pob.call("get_skill_setup", { main_only: false });
const groups = setup.split("**Group ").slice(1).map((b) => ({ i: Number(b.match(/^(\d+)/)[1]), label: (b.match(/Label: ([^\n]+)/) || [, ""])[1].trim(), gems: [...b.matchAll(/^\s+\d+\. (.+?) \(/gm)].map((m) => m[1]) }));
const mainIdx = Number((fs.readFileSync(f, "utf8").match(/<Build [^>]*mainSocketGroup="(\d+)"/) || [, 1])[1]);
const clearG = (groups.find((g) => /^Clear/.test(g.label)) || groups.find((g) => g.i === mainIdx) || groups[0]).i; // no Clear link: the main skill clears
const moveG = groups.find((g) => g.label === "Move");
const clearSkill = (groups.find((g) => g.i === clearG) || groups[0]).gems[0];
const g = (t, k) => Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
async function read(filters) { let t = ""; for (const x of filters) t += await pob.call("export_full_stats", { filter: x }); return t; }
async function evalCombo(M, mods) {
  const cfg = { enemyIsBoss: "None", enemyLevel: M, multiplierMapModTier: modTier };
  const pre = mods.filter((m) => PREFIX.includes(m)), suf = mods.filter((m) => SUFFIX.includes(m));
  for (let i = 1; i <= 4; i++) { cfg[`MapPrefix${i}`] = pre[i - 1] || "NONE"; cfg[`MapSuffix${i}`] = suf[i - 1] || "NONE"; }
  for (const [c, v] of Object.entries(CURSES)) cfg[v] = mods.includes("of " + c) ? curseLvl : 0;
  for (const [k, v] of Object.entries(cfg)) await pob.call("set_config", { config_name: k, value: v });
  await pob.call("set_main_skill", { group_index: "main" });
  const main = await read(["DPS", "HitAverage"]);
  const def = await read(["NumberOf", "EHP", "Life", "Speed", "MaximumHitTaken"]);
  await pob.call("set_main_skill", { group_index: clearG });
  const cl = await read(["Average", "Speed", "Chain", "Projectile", "Pierce", "AreaOfEffect", "Mana", "HitAverage", "Leech"]);
  let leap = 0;
  if (moveG && moveG.gems.includes("Leap Slam")) { await pob.call("set_main_skill", { group_index: moveG.i }); leap = g(await read(["Speed"]), "Speed"); }
  await pob.call("set_config", { config_name: "enemyIsBoss", value: "Boss" });
  await pob.call("set_main_skill", { group_index: "main" });
  const boss = await read(["DPS", "NumberOf"]);
  await pob.call("set_config", { config_name: "enemyIsBoss", value: "None" });
  const types = ["Physical", "Lightning", "Cold", "Fire", "Chaos"];
  return {
    dps: g(main, "CombinedDPS"), dpsBoss: g(boss, "CombinedDPS"), H: g(def, "TotalNumberOfHits"), Hboss: g(boss, "TotalNumberOfHits"), ehp: g(def, "TotalEHP"),
    rec: g(def, "LifeRegenRecovery") + g(cl, "LifeLeechGainRate"), ms: g(def, "EffectiveMovementSpeedMod"), leap,
    cHit: g(cl, "AverageHit") || g(cl, "AverageDamage"), cRate: g(cl, "HitSpeed") || g(cl, "Speed"), proj: g(cl, "ProjectileCount"), chain: g(cl, "ChainMax"),
    pierce: g(cl, "PierceCount"), radius: g(cl, "AreaOfEffectRadiusMetres"),
    manaOk: g(cl, "ManaPerSecondCost") <= g(cl, "ManaRegenRecovery") + g(cl, "ManaLeechGainRate") + 1 || g(cl, "ManaUnreserved") > 400,
    hitByType: Object.fromEntries(types.map((t) => [t, Math.max(g(main, t + "HitAverage"), g(cl, t + "HitAverage"))])),
    maxHit: Object.fromEntries(types.map((t) => [t, g(def, t + "MaximumHitTaken")])),
  };
}
function targets(n, e) { // pack of n within 3 m (same rules as clear_bench.mjs / final_clear.mjs)
  const sk = clearSkill;
  let tg;
  if (/Storm Brand/.test(sk)) tg = 3;
  else if (sk === "Crackling Lance") tg = 4;
  else if (sk === "Spark of the Nova") tg = 0.6 * Math.max(1, e.proj) * (1 + e.chain);
  else if (e.proj > 0) tg = (e.proj + Math.min(e.pierce, 3)) * (1 + e.chain) * (sk === "Spark" ? 0.5 : 1);
  else if (e.chain > 0) tg = 1 + e.chain;
  else if (e.radius > 0) tg = 8 * Math.min(1, e.radius ** 2 / 9) * (/Tendrils/.test(sk) ? 0.5 : 1);
  else tg = 1;
  return Math.max(1, Math.min(n, tg));
}
function simulate(M, mods, e) {
  const lifeMult = mods.reduce((a, m) => a * (LIFEMODS[m] || 1), 1), fleet = mods.includes("Fleet") ? 1.25 : 1;
  const dead = mods.includes("of Deadliness"), crit = dead ? 0.2 : 0.05, cm = dead ? 1.85 : 1.5, nonCrit = 1 / (1 + crit * (cm - 1));
  const packSize = 1 + 0.04 * mods.length;
  const white = ip(LIFE, M, true) * lifeMult, magic = white * (1 + ip(MAG, M)), rare = white * (1 + ip(RAR, M)) * 1.5;
  const boss = 30 * rare * (mods.includes("Titan's") ? 1.35 : 1);
  const walk = V0 * e.ms, vCharge = V0 * (e.ms + 1.0) * 0.8, vLeap = 6 * e.leap * 0.9;
  const shield = moveG && moveG.gems.includes("Shield Charge");
  const v = Math.max(walk, shield ? vCharge : 0, vLeap) + (moveG ? 5 / 3 : 0);
  const n = Math.round(8 * packSize), hk = Math.max(1, Math.ceil(magic / Math.max(e.cHit, 1)));
  const tPack = hk * Math.ceil(n / targets(n, e)) / Math.max(e.cRate * (e.manaOk ? 1 : 0.4), 0.01) + 0.3;
  const tRare = rare / Math.max(e.dps, 1) + 0.5, tBoss = boss / Math.max(e.dpsBoss, 1) + 3; // exposure: approach + kill (boss phases add 5 s of map time below)
  const unitDmg = e.ehp / Math.max(e.H, 0.01); // life lost per raw hit
  const recHit = (t) => 0.5 * e.rec * t / unitDmg;
  const xpN = ip(XP, M, true) * xpPen(M), xpNext = ip(XPNEXT, L, true);
  // reflect: tested separately, a combo here never contains it
  const encounter = (lam, H, t, w) => { // returns true if the player dies
    let k = 0, p = Math.exp(-lam), u = rnd(), s = p; while (u > s && k < 400) { k++; p *= lam / k; s += p; }
    let d = 0; for (let i = 0; i < k; i++) d += w * (rnd() < crit ? cm : 1) * nonCrit * (0.8 + 0.4 * rnd());
    return d - recHit(t) >= H;
  };
  let sum = { xp: 0, time: 0, deaths: 0, fail: 0 };
  for (let r = 0; r < RUNS; r++) {
    let time = 1600 / v, xp = 0, deaths = 0, over = false;
    const enc = [];
    for (let i = 0; i < 70; i++) enc.push("p"); for (let i = 0; i < 12; i++) enc.push("r");
    for (const x of enc) {
      if (over) break;
      if (x === "p") { time += tPack; if (encounter(3 * (tPack + 0.5) / 1.5 * fleet, e.H, tPack, 1)) { deaths++; time += 30; } else xp += n * 0.75 * xpN + n * 0.25 * 2 * xpN; }
      else { const t = tRare + tPack * 0.5; time += t; if (encounter((t + 1) / 1.2 * fleet, e.H, t, 1.5)) { deaths++; time += 30; } else xp += (5 + 4) * xpN; }
      if (deaths >= 6) over = true;
    }
    if (!over) { time += tBoss + 5; let bd = false; while (encounter(tBoss / 2 * 0.5 * fleet, e.Hboss, tBoss, 1)) { deaths++; time += 30 + tBoss * 0.5; if (deaths >= 6) { bd = true; break; } } if (!bd) xp += 25 * xpN; }
    const net = xp - deaths * 0.15 * xpNext;
    sum.xp += net; sum.time += time; sum.deaths += deaths; sum.fail += deaths >= 6 ? 1 : 0;
  }
  return { xpMin: sum.xp / (sum.time / 60), mapMin: sum.time / RUNS / 60, deaths: sum.deaths / RUNS, fail: sum.fail / RUNS, tPack, tRare, tBoss, hk, v };
}
const out = { build: f, L, mode, clearSkill, steps: [] };
for (const [name, M, k] of LADDER) {
  const combos = k === 0 ? [[]] : Array.from({ length: COMBOS }, () => combo(k));
  const res = [];
  for (const mods of combos) { const e = await evalCombo(M, mods); res.push({ mods, e: { H: e.H, Hboss: e.Hboss, dps: e.dps, cHit: e.cHit }, ...simulate(M, mods, e) }); }
  const avg = (key) => res.reduce((a, r) => a + r[key], 0) / res.length;
  const worst = res.reduce((a, r) => (r.deaths > a.deaths ? r : a), res[0]);
  const step = { name, M, k, xpMin: avg("xpMin"), mapMin: avg("mapMin"), deaths: avg("deaths"), fail: avg("fail"), worst: { mods: worst.mods, deaths: worst.deaths, H: worst.e.H, Hboss: worst.e.Hboss }, res };
  out.steps.push(step);
  console.log(`${f} ${name.padEnd(4)} M${M} mods ${k}: ${(step.xpMin / 1e6).toFixed(2)}M XP/мин нетто, карта ${step.mapMin.toFixed(1)} мин, смертей ${step.deaths.toFixed(2)}/карту, провал ${(step.fail * 100).toFixed(0)}% | худшее: ${worst.mods.join(", ") || "—"} (${worst.deaths.toFixed(2)} смертей, ударов ${worst.e.H.toFixed(1)} / босс ${worst.e.Hboss.toFixed(1)})`);
}
// reflect check at the top tier without other mods
const Mtop = LADDER[LADDER.length - 1][1];
for (const r of ["Punishing", "Mirrored"]) {
  const e = await evalCombo(Mtop, []);
  const pct = 0.18, types = r === "Punishing" ? ["Physical"] : ["Lightning", "Cold", "Fire"];
  const worst = Math.max(...types.map((t) => (e.hitByType[t] * pct) / Math.max(e.maxHit[t], 1)));
  out[r] = worst;
  console.log(`${f} ${r} (отражение 18%): отражённый удар / ваш макс. удар = ${worst.toFixed(2)}${worst >= 1 ? "  → смерть с одного своего удара, такую карту не бегать" : ""}`);
}
fs.writeFileSync(outF, JSON.stringify(out, null, 1));
pob.close(); process.exit(0);
