// УСТАРЕЛО (аудит 2026-11-20 против PoB 2.68.1): использовать campaign_sim2.mjs. Известные расхождения этой версии:
//  - удар обычного монстра в PoB только физический (ConfigOptions.lua:2121) — стихии, хаос и сопротивления не видны;
//  - заглушка урона врага через MCP не пересчитывается при смене enemyLevel (удар уровня персонажа, а не зоны);
//  - не проверяется, что один каст вообще оплачивается (ManaCost <= ManaUnreserved; The Covenant: мана И жизнь);
//  - map_run: суффиксы "of Balance", "of Transience", "of Blinding" PoB не принимает (set_config их тихо отклонял).
// Campaign simulator, acts 1-10 (exile-leveling route, area levels from its areas.json): the character levels up from the XP it
// earns, uses the guide's stage build for its current level (stage files *m.xml with Clear and Move links), monsters are the zone
// level, the resistance penalty is 0 in acts 1-5 and -30% in acts 6-10. Expected-value run: each encounter adds its death
// probability (Monte Carlo of hits vs hits-to-die) and the XP / time it costs. Death: -15% of the XP needed for the next level, +30 s.
//   node campaign_sim.mjs <Templar|Ranger> <out.json>
// Policies: "рывок" (4 blocking packs per zone, no rares), "по пути" (16 path packs, 2 rares), "всё" (+8 side packs with a 30 m detour, 3 rares).
// ASSUMPTIONS (as in map_run.mjs / zone_sim.mjs): zone path 350 m on the first visit, 175 m on a revisit with no monsters, town visit
// 15 s; pack = 6 normal + 2 magic within 3 m; act bosses = 20 rares (+8 s phases), other route bosses = 6 rares (+3 s); XP magic x2,
// rare x5, act boss x25, other boss x10; monsters attack as in map_run.mjs; base run speed 4.6 m/s. Before level 12 the level-12 stage
// is used, which overstates damage on levels 1-11.
// DENS multiplies monsters per pack (calibration: the base map gives too little XP for a normal campaign, see JOURNAL.md).
import fs from "node:fs";
import { connect } from "../../lib/pobmcp.mjs";
import { bn, data } from "../../lib/paths.mjs";
const [cls, outF] = process.argv.slice(2);
const DENS = Number(process.env.DENS || 1), POL = process.env.POLICY ? process.env.POLICY.split(",") : ["рывок", "по пути", "всё"];
const ROUTE = JSON.parse(fs.readFileSync(data("campaign_route.json"), "utf8"));
const STAGES = process.env.STAGES ? process.env.STAGES.split(",").map((x) => { const [a, b] = x.split(":"); return [Number(a), b]; }) : cls === "Templar"
  ? [[1, "t1m.xml"], [22, "t2m.xml"], [33, "t3m.xml"], [45, "t4m.xml"], [57, "t5m.xml"], [68, "t6m.xml"]]
  : [[1, "r1m.xml"], [22, "r2m.xml"], [33, "r3m.xml"], [45, "r4m.xml"], [57, "r5m.xml"], [68, "r6m.xml"]];
const TOTAL = [0, 0, 525, 1760, 3781, 7184, 12186, 19324, 29377, 43181, 61693, 85990, 117506, 157384, 207736, 269997, 346462, 439268, 551295, 685171, 843709,
  1030734, 1249629, 1504995, 1800847, 2142652, 2535122, 2984677, 3496798, 4080655, 4742836, 5490247, 6334393, 7283446, 8348398, 9541110, 10874351,
  12361842, 14018289, 15859432, 17905634, 20171471, 22679999, 25456123, 28517857, 31897771, 35621447, 39721017, 44225461, 49176560, 54607467,
  60565335, 67094245, 74247659, 82075627, 90631041, 99984974, 110197515, 121340161, 133497202, 146749362, 161191120, 176922628, 194049893,
  212684946, 232956711, 255001620, 278952403, 304972236, 333233648, 363906163, 397194041, 433314021, 472476370]; // total XP at level (index); poedb-checked at 12,17,22,27,33,38,45,50,57,62,68,73
const ip = (T, x, geo) => { for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [a, va] = T[i - 1], [b, vb] = T[i], t = (x - a) / (b - a); return geo ? va * Math.pow(vb / va, t) : va + (vb - va) * t; } return T[T.length - 1][1]; };
const LIFE = [[1, 15], [10, 55], [20, 152], [30, 359], [40, 783], [50, 1629], [60, 3279], [68, 5642], [70, 6449]];
const XP = [[1, 10], [10, 173], [13, 297], [20, 748], [23, 1013], [27, 1437], [30, 1812], [33, 2235], [37, 2873], [40, 3407], [45, 4415], [50, 5561], [57, 7413], [60, 8265], [62, 8781], [68, 10255], [70, 10720]];
const MAG = [[1, 0.5], [10, 0.53], [20, 0.57], [30, 0.61], [40, 0.64], [50, 0.68], [60, 0.72], [68, 0.75], [100, 0.75]];
const RAR = [[1, 0.33], [10, 0.42], [20, 0.52], [30, 0.62], [40, 0.72], [50, 0.82], [60, 0.92], [68, 1.0], [100, 1.0]];
const ACTBOSS = /Merveil|Vaal Oversoul|Dominus|Malachai|Kitava|Tsoagoth|Arakaali|Lunaris, Eternal|Solaris, Eternal|Depraved Trinity|Shakari|Brine King/;
const pen = (L, M) => { const safe = 3 + Math.floor(L / 16), eff = Math.max(Math.abs(L - M) - safe, 0); return Math.pow((L + 5) / (L + 5 + Math.pow(eff, 2.5)), 1.5); };
const pob = await connect();
const g = (t, k) => Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
const cache = new Map();
async function evalAt(file, M, penalty) {
  const key = `${file}|${M}|${penalty}`;
  if (cache.has(key)) return cache.get(key);
  await pob.call("lua_load_build", { build_name: bn(file) });
  const setup = await pob.call("get_skill_setup", { main_only: false });
  const groups = setup.split("**Group ").slice(1).map((b) => ({ i: Number(b.match(/^(\d+)/)[1]), label: (b.match(/Label: ([^\n]+)/) || [, ""])[1].trim(), gems: [...b.matchAll(/^\s+\d+\. (.+?) \(/gm)].map((m) => m[1]) }));
  const mainIdx = Number((fs.readFileSync(file, "utf8").match(/<Build [^>]*mainSocketGroup="(\d+)"/) || [, 1])[1]);
  const clearG = groups.find((x) => /^Clear/.test(x.label)) || groups.find((x) => x.i === mainIdx) || groups[0], moveG = groups.find((x) => x.label === "Move");
  for (const [k, v] of [["enemyIsBoss", "None"], ["enemyLevel", M], ["resistancePenalty", penalty]]) await pob.call("set_config", { config_name: k, value: v });
  const read = async (fs_) => { let t = ""; for (const x of fs_) t += await pob.call("export_full_stats", { filter: x }); return t; };
  await pob.call("set_main_skill", { group_index: "main" });
  const main = await read(["DPS", "NumberOf", "EHP", "Life", "Speed"]);
  await pob.call("set_main_skill", { group_index: clearG.i });
  const cl = await read(["Average", "Speed", "Chain", "Projectile", "Pierce", "AreaOfEffect", "Mana", "Leech"]);
  let leap = 0;
  if (moveG && moveG.gems.includes("Leap Slam")) { await pob.call("set_main_skill", { group_index: moveG.i }); leap = g(await read(["Speed"]), "Speed"); }
  await pob.call("set_config", { config_name: "enemyIsBoss", value: "Boss" });
  await pob.call("set_main_skill", { group_index: "main" });
  const boss = await read(["DPS", "NumberOf"]);
  const e = {
    dps: g(main, "CombinedDPS"), dpsBoss: g(boss, "CombinedDPS"), H: g(main, "TotalNumberOfHits"), Hboss: g(boss, "TotalNumberOfHits"), ehp: g(main, "TotalEHP"),
    rec: g(main, "LifeRegenRecovery") + g(cl, "LifeLeechGainRate"), ms: g(main, "EffectiveMovementSpeedMod"), leap,
    cHit: g(cl, "AverageHit") || g(cl, "AverageDamage"), cRate: g(cl, "HitSpeed") || g(cl, "Speed"), proj: g(cl, "ProjectileCount"), chain: g(cl, "ChainMax"),
    pierce: g(cl, "PierceCount"), radius: g(cl, "AreaOfEffectRadiusMetres"), clearSkill: clearG.gems[0],
    shield: !!(moveG && moveG.gems.includes("Shield Charge")), move: !!moveG,
    manaOk: g(cl, "ManaPerSecondCost") <= g(cl, "ManaRegenRecovery") + g(cl, "ManaLeechGainRate") + 1 || g(cl, "ManaUnreserved") > 400,
  };
  cache.set(key, e);
  return e;
}
function targets(n, e) {
  const sk = e.clearSkill; let tg;
  if (/Storm Brand/.test(sk)) tg = 3; else if (sk === "Crackling Lance") tg = 4;
  else if (sk === "Spark of the Nova") tg = 0.6 * Math.max(1, e.proj) * (1 + e.chain);
  else if (e.proj > 0) tg = (e.proj + Math.min(e.pierce, 3)) * (1 + e.chain) * (sk === "Spark" ? 0.5 : 1);
  else if (e.chain > 0) tg = 1 + e.chain;
  else if (e.radius > 0) tg = 8 * Math.min(1, e.radius ** 2 / 9) * (/Tendrils/.test(sk) ? 0.5 : 1);
  else tg = 1;
  return Math.max(1, Math.min(n, tg));
}
let seed = 777; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pcache = new Map();
function pDeath(lam, H, recHits, w) { // Monte Carlo: Poisson(lam) hits of weight w (+-20%, 5% crits x1.5) vs H hits + recovered hits
  const key = [lam.toFixed(2), H.toFixed(1), recHits.toFixed(1), w].join("|");
  if (pcache.has(key)) return pcache.get(key);
  let dead = 0; const N = 3000, nonCrit = 1 / (1 + 0.05 * 0.5);
  for (let s = 0; s < N; s++) {
    let k = 0, p = Math.exp(-lam), u = rnd(), c = p; while (u > c && k < 400) { k++; p *= lam / k; c += p; }
    let d = 0; for (let i = 0; i < k; i++) d += w * (rnd() < 0.05 ? 1.5 : 1) * nonCrit * (0.8 + 0.4 * rnd());
    if (d - recHits >= H) dead++;
  }
  const r = dead / N; pcache.set(key, r); return r;
}
const result = {};
for (const pol of POL) {
  let L = 1, xp = 0, time = 0, deaths = 0, act = 1;
  const acts = [];
  const lvlUp = () => { while (L < 73 && xp >= TOTAL[L + 1]) L++; };
  const stageFile = () => STAGES.filter(([from]) => from <= L).pop()?.[1] || STAGES[0][1];
  let zoneM = 1;
  for (const ev of ROUTE) {
    if (ev.act !== act) { acts.push({ act, L, min: time / 60, deaths }); act = ev.act; }
    const penalty = ev.act <= 5 ? 0 : -30;
    if (ev.t === "town") { time += 15; continue; }
    if (ev.t === "zone") {
      zoneM = ev.lvl;
      const e = await evalAt(stageFile(), zoneM, penalty);
      const walk = 4.6 * e.ms, v = Math.max(walk, e.shield && L >= 4 ? 4.6 * (e.ms + 1.0) * 0.8 : 0, 6 * e.leap * 0.9) + (e.move && L >= 4 ? 5 / 3 : 0);
      if (!ev.first) { time += 175 / v; continue; }
      const nPacks = pol === "рывок" ? 4 : pol === "по пути" ? 16 : 24, nRare = pol === "рывок" ? 0 : pol === "по пути" ? 2 : 3;
      time += (350 + (pol === "всё" ? 8 * 30 : 0)) / v;
      const white = ip(LIFE, zoneM, true), magic = white * (1 + ip(MAG, zoneM)), rare = white * (1 + ip(RAR, zoneM)) * 1.5;
      const hk = Math.max(1, Math.ceil(magic / Math.max(e.cHit, 1)));
      const nMon = Math.round(8 * DENS), tPack = hk * Math.ceil(nMon / targets(nMon, e)) / Math.max(e.cRate * (e.manaOk ? 1 : 0.4), 0.01) + 0.3;
      const unit = e.ehp / Math.max(e.H, 0.01), rec = (t) => 0.5 * e.rec * t / unit;
      for (let i = 0; i < nPacks + nRare; i++) {
        lvlUp();
        const isRare = i >= nPacks, t = isRare ? rare / Math.max(e.dps, 1) + 0.5 + tPack * 0.5 : tPack;
        const p = isRare ? pDeath((t + 1) / 1.2, e.H, rec(t), 1.5) : pDeath(Math.min(3 * DENS, 5) * (t + 0.5) / 1.5, e.H, rec(t), 1);
        const gain = (isRare ? 9 : 10 * DENS) * ip(XP, zoneM, true) * pen(L, zoneM);
        xp += gain * (1 - p) - p * 0.15 * (TOTAL[L + 1] - TOTAL[L]); time += t + p * 30; deaths += p;
        if (xp < TOTAL[L]) xp = TOTAL[L];
      }
      lvlUp();
      continue;
    }
    if (ev.t === "boss") {
      const e = await evalAt(stageFile(), zoneM, penalty);
      const big = ACTBOSS.test(ev.name), rare = ip(LIFE, zoneM, true) * (1 + ip(RAR, zoneM)) * 1.5, life = (big ? 20 : 6) * rare;
      const tKill = life / Math.max(e.dpsBoss, 1), expo = tKill + 3;
      const unit = e.ehp / Math.max(e.H, 0.01);
      const p = pDeath(expo / 2 * 0.5, e.Hboss, 0.5 * e.rec * expo / unit, 1);
      xp += (big ? 25 : 10) * ip(XP, zoneM, true) * pen(L, zoneM) - p * 0.15 * (TOTAL[L + 1] - TOTAL[L]);
      if (xp < TOTAL[L]) xp = TOTAL[L];
      time += expo + (big ? 8 : 3) + p * 30; deaths += p; lvlUp();
    }
  }
  acts.push({ act, L, min: time / 60, deaths });
  result[pol] = { acts, L, hours: time / 3600, deaths, xp };
  console.log(`\n## ${cls} — ${pol}: ${(time / 3600).toFixed(2)} ч, конец кампании ${L} ур., смертей ${deaths.toFixed(2)}`);
  console.log("   " + acts.map((a) => `A${a.act}: ${a.L} ур., ${a.min.toFixed(0)} мин, смертей ${a.deaths.toFixed(2)}`).join(" | "));
}
fs.writeFileSync(outF, JSON.stringify(result, null, 1));
pob.close(); process.exit(0);
