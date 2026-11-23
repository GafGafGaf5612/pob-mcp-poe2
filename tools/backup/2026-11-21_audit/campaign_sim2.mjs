// Campaign simulator v2 = campaign_sim.mjs + ailments on you and an immunity plan by act (ail_lib.mjs). Hits as in v1 (PoB's default
// normal-monster hit, physical; the density was calibrated with it) - element-aware hits made the calibrated campaign meaningless
// (hundreds of deaths: chaos / elemental packs of zone level vs stage defences), so here the ailments (bleed, CB, shock, freeze,
// ignite) ride on top of the v1 hits with the same hit size; the pack's type only decides which ailment it can apply.
// ELEM=1 switches to per-damage-type hits to die (measureTypes) and SUSTAIN=1 multiplies DPS by mana sustain: the honest modes
// for checking an act where the stage has negative cold/chaos resistance or an Archmage link.
//   PLAN=none|plan node campaign_sim2.mjs <Templar|Ranger> <out.json>   (POLICY / DENS / STAGES as in v1; default policy "по пути")
// Plan (what the character can have at that point of the campaign; PoB stage files have no flasks, so flasks are an overlay):
//   L8+  life flask "of Sealing" (reactive bleed + corrupted blood, 6-8 s), L6+ utility flask "of the Deer" (freeze, during effect,
//   45-49% less duration -> up 60% of the time in the campaign: fewer kills per flask than on maps), L10+ "of the Urchin" (ignite) —
//   cheap magic flasks from vendors / Alteration; pantheon base souls only (no Divine Vessel upgrades in the campaign):
//   act 6+ minor Abberath (60% less ignite duration), act 7+ major Arakaali (10% less DoT taken), act 9+ minor Garukhan (60% less shock).
// PLAN=plan3: plan2 + "of the Deer" (freeze immunity during effect) on the defensive utility flask from level 27.
// PLAN=plan2: reactive suffixes on flasks you carry anyway — mana flask "of Convection" (freeze, L4), mana flask "of Damping" (ignite,
//   L6), life flask "of Sealing" (bleed + CB, L8), Quicksilver "of the Conger" (shock during effect, L6); same pantheon.
// MOFF=1: every zone's monsters are 4-5 levels above the character (user's scenario) instead of the area level.
// v1 header follows.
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
import { connect } from "../lib/pobmcp.mjs";
import { ailStats, encounterLoss, drawPack, immunities, hit0, measureTypes } from "../lib/ail_lib.mjs";
import { bn, data } from "../lib/paths.mjs";
const PLAN = process.env.PLAN || "plan";
const [cls, outF] = process.argv.slice(2);
const DENS = Number(process.env.DENS || 2.75), POL = process.env.POLICY ? process.env.POLICY.split(",") : ["по пути"];
// Opt-in honest modes (old reports keep the calibrated physical-only numbers):
//   ELEM=1    per-damage-type hits to die (ail_lib.measureTypes) instead of physical for every pack type
//   SUSTAIN=1 main-skill DPS multiplied by min(1, (regen + leech) / mana per second)
const ELEM = process.env.ELEM === "1", SUSTAIN = process.env.SUSTAIN === "1";
const ROUTE = JSON.parse(fs.readFileSync(data("campaign_route.json"), "utf8"));
const STAGES = process.env.STAGES ? process.env.STAGES.split(",").map((x) => { const [a, b] = x.split(":"); return [Number(a), b]; }) : cls === "Templar"
  ? [[1, "t1c.xml"], [22, "t2c.xml"], [33, "t3c.xml"], [45, "t4c.xml"], [57, "t5c.xml"], [68, "t6c.xml"]]
  : [[1, "r1c.xml"], [22, "r2c.xml"], [33, "r3c.xml"], [45, "r4c.xml"], [57, "r5c.xml"], [68, "r6c.xml"]]; // the guide's stage files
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
  // hits as in v1 (PoB's default normal-monster hit; the campaign density was calibrated with it); ailments on top, same hit size
  await pob.call("set_main_skill", { group_index: "main" });
  const main = await read(["DPS", "NumberOf", "EHP", "Life", "Speed", "PhysicalTakenHit", "ManaCost", "ManaUnreserved", "ManaPerSecondCost", "ManaRegenRecovery", "ManaLeechGainRate"]);
  // audit 2026-11-20: a skill whose single cast costs more than the unreserved mana cannot be used at all (The Covenant makes skills
  // cost mana AND life); v1/v2 only compared mana per second with regen + leech
  const mainPayable = g(main, "ManaCost") <= g(main, "ManaUnreserved");
  const st = await ailStats(pob);
  const raw = g(main, "PhysicalTakenHitMult") > 0 ? g(main, "PhysicalTakenHit") / g(main, "PhysicalTakenHitMult") : 0;
  const H1 = g(main, "TotalNumberOfHits"), N1 = g(main, "NumberOfDamagingHits");
  const ty = ELEM ? await measureTypes(pob, M) : { H: Object.fromEntries(["Physical", "Fire", "Cold", "Lightning", "Chaos"].map((t) => [t, H1])), N: Object.fromEntries(["Physical", "Fire", "Cold", "Lightning", "Chaos"].map((t) => [t, N1])) };
  const manaCost = g(main, "ManaPerSecondCost"), manaRegen = g(main, "ManaRegenRecovery") + g(main, "ManaLeechGainRate");
  const sustain = manaCost > 0 ? Math.min(1, manaRegen / manaCost) : 1;
  await pob.call("set_main_skill", { group_index: clearG.i });
  const cl = await read(["Average", "Speed", "Chain", "Projectile", "Pierce", "AreaOfEffect", "Mana", "Leech"]);
  let leap = 0;
  if (moveG && moveG.gems.includes("Leap Slam")) { await pob.call("set_main_skill", { group_index: moveG.i }); leap = g(await read(["Speed"]), "Speed"); }
  await pob.call("set_config", { config_name: "enemyIsBoss", value: "Boss" });
  await pob.call("set_main_skill", { group_index: "main" });
  const boss = await read(["DPS", "NumberOf"]);
  const e = {
    dps: mainPayable ? g(main, "CombinedDPS") * (SUSTAIN ? sustain : 1) : 0,
    dpsBoss: mainPayable ? g(boss, "CombinedDPS") * (SUSTAIN ? sustain : 1) : 0,
    mainPayable, sustain, H: g(main, "TotalNumberOfHits"), Hboss: g(boss, "TotalNumberOfHits"), ehp: g(main, "TotalEHP"),
    rec: g(main, "LifeRegenRecovery") + g(cl, "LifeLeechGainRate"), ms: g(main, "EffectiveMovementSpeedMod"), leap,
    cHit: g(cl, "AverageHit") || g(cl, "AverageDamage"), cRate: g(cl, "HitSpeed") || g(cl, "Speed"), proj: g(cl, "ProjectileCount"), chain: g(cl, "ChainMax"),
    pierce: g(cl, "PierceCount"), radius: g(cl, "AreaOfEffectRadiusMetres"), clearSkill: clearG.gems[0],
    shield: !!(moveG && moveG.gems.includes("Shield Charge")), move: !!moveG,
    manaOk: g(cl, "ManaCost") <= g(cl, "ManaUnreserved") && (g(cl, "ManaPerSecondCost") <= g(cl, "ManaRegenRecovery") + g(cl, "ManaLeechGainRate") + 1 || g(cl, "ManaUnreserved") > 400),
    ty, st, Nb: g(boss, "NumberOfDamagingHits"), file, kHit: raw > 0 ? raw / hit0(M) : 1,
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
// immunity overlay at character level L / act (see header); "none" = nothing
function planIm(L, act) {
  if (PLAN === "noail") return { during: {}, reactive: {}, cb: true, reflect: { Physical: 0, Elemental: 0 }, shockEff: 0, igniteDur: 0, bleedMove: 0, dotTaken: 0, freezeImmune: true };
  const im = immunities("", { pantheon: PLAN === "none" ? {} : { major: act >= 7 ? "Arakaali" : "None", minor: act >= 9 ? "Garukhan" : act >= 6 ? "Abberath" : "None" } });
  if (PLAN === "plan") {
    if (L >= 8) { im.reactive.Bleed = true; im.reactive.CB = true; }
    if (L >= 6) im.during.Freeze = true;
    if (L >= 10) im.during.Ignite = true;
  }
  if (PLAN === "plan3" && L >= 27) im.during.Freeze = true; // plan2 + "of the Deer" on the utility flask (Jade / Granite, item level 4+)
  if (PLAN === "plan2" || PLAN === "plan3") { // reactive suffixes on the flasks you carry anyway (mana / life) + Quicksilver against shock
    if (L >= 4) im.reactive.Freeze = true;   // mana flask "of Convection" (item level 4)
    if (L >= 6) im.reactive.Ignite = true;   // mana flask "of Damping" (6)
    if (L >= 8) { im.reactive.Bleed = true; im.reactive.CB = true; } // life flask "of Sealing" (8)
    if (L >= 6) im.during.Shock = true;      // Quicksilver "of the Conger" (6), during effect
  }
  return im;
}
const causes = {};
function pDeath(e, M, kind, lam, t, w, L, act) { // Monte Carlo over pack types and ailments (ail_lib.encounterLoss)
  const im = planIm(L, act);
  const key = [e.file, M, kind, lam.toFixed(1), t.toFixed(1), w, JSON.stringify(im)].join("|");
  const add = (r) => { for (const [ck, v] of Object.entries(r.c)) causes[`A${act} ${ck}`] = (causes[`A${act} ${ck}`] || 0) + v; return r.p; };
  if (pcache.has(key)) return add(pcache.get(key));
  let dead = 0; const N = 1500, rec = 0.5 * e.rec * t / Math.max(e.st.pool, 1), c = {};
  for (let s = 0; s < N; s++) {
    let k = 0, p = Math.exp(-lam), u = rnd(), cc = p; while (u > cc && k < 400) { k++; p *= lam / k; cc += p; }
    const pack = kind === "boss" ? { type: "Boss", cbPack: rnd() < 0.05 } : drawPack(rnd);
    const r = encounterLoss(e.st, e.ty, im, k, w, t, { M, mods: [], dmgMult: e.kHit, boss: kind === "boss", up: kind === "boss" ? 0.4 : 0.6, Hb: e.Hboss, Nb: e.Nb, ...pack }, rnd);
    if (r.loss - rec >= 1) { dead++; const ck = pack.type + (r.tags.size ? "+" + [...r.tags].join("+") : ""); c[ck] = (c[ck] || 0) + 1 / N; }
  }
  const r = { p: dead / N, c }; pcache.set(key, r);
  if (process.env.DEBUG && r.p > 0.2 && (globalThis.__dbg = (globalThis.__dbg || 0) + 1) < 10) console.log("DBG", e.file, M, kind, "lam", lam.toFixed(1), "t", t.toFixed(1), "H", JSON.stringify(Object.fromEntries(Object.entries(e.ty.H).map(([a, b]) => [a, +b.toFixed(1)]))), "pool", Math.round(e.st.pool), "rec", Math.round(e.rec), "p", r.p.toFixed(3));
  return add(r);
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
      zoneM = process.env.MOFF ? Math.min(L + (rnd() < 0.5 ? 4 : 5), 84) : ev.lvl; // MOFF=1: monsters 4-5 levels above you
      const e = await evalAt(stageFile(), zoneM, penalty);
      const walk = 4.6 * e.ms, v = Math.max(walk, e.shield && L >= 4 ? 4.6 * (e.ms + 1.0) * 0.8 : 0, 6 * e.leap * 0.9) + (e.move && L >= 4 ? 5 / 3 : 0);
      if (!ev.first) { time += 175 / v; continue; }
      const nPacks = pol === "рывок" ? 4 : pol === "по пути" ? 16 : 24, nRare = pol === "рывок" ? 0 : pol === "по пути" ? 2 : 3;
      time += (350 + (pol === "всё" ? 8 * 30 : 0)) / v;
      const white = ip(LIFE, zoneM, true), magic = white * (1 + ip(MAG, zoneM)), rare = white * (1 + ip(RAR, zoneM)) * 1.5;
      const hk = Math.max(1, Math.ceil(magic / Math.max(e.cHit, 1)));
      const nMon = Math.round(8 * DENS), tPack = hk * Math.ceil(nMon / targets(nMon, e)) / Math.max(e.cRate * (e.manaOk ? 1 : 0.4), 0.01) + 0.3;
      for (let i = 0; i < nPacks + nRare; i++) {
        lvlUp();
        const isRare = i >= nPacks, t = isRare ? rare / Math.max(e.dps, 1) + 0.5 + tPack * 0.5 : tPack;
        const p = isRare ? pDeath(e, zoneM, "rare", (t + 1) / 1.2, t, 1.5, L, ev.act) : pDeath(e, zoneM, "pack", Math.min(3 * DENS, 5) * (t + 0.5) / 1.5, t, 1, L, ev.act);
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
      const p = pDeath(e, zoneM, "boss", expo / 2 * 0.5, expo, 1, L, ev.act);
      xp += (big ? 25 : 10) * ip(XP, zoneM, true) * pen(L, zoneM) - p * 0.15 * (TOTAL[L + 1] - TOTAL[L]);
      if (xp < TOTAL[L]) xp = TOTAL[L];
      time += expo + (big ? 8 : 3) + p * 30; deaths += p; lvlUp();
    }
  }
  acts.push({ act, L, min: time / 60, deaths });
  result[pol] = { acts, L, hours: time / 3600, deaths, xp, causes: Object.fromEntries(Object.entries(causes).sort((a, b) => b[1] - a[1]).slice(0, 15)) };
  console.log(`\n## ${cls} — ${pol}: ${(time / 3600).toFixed(2)} ч, конец кампании ${L} ур., смертей ${deaths.toFixed(2)}`);
  console.log("   " + acts.map((a) => `A${a.act}: ${a.L} ур., ${a.min.toFixed(0)} мин, смертей ${a.deaths.toFixed(2)}`).join(" | "));
  console.log("   частые причины (смерть на столкновение, сумма вероятностей по типам столкновений): " + Object.entries(causes).sort((a, b) => b[1] - a[1]).slice(0, 8).map(([k, v]) => `${k} ${v.toFixed(2)}`).join(", "));
}
fs.writeFileSync(outF, JSON.stringify(result, null, 1));
pob.close(); process.exit(0);
