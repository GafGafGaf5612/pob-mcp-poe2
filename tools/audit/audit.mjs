// Checklist audit of one build (stage of the leveling or final) in PoB 2.68.1 + the v2 models (ail_lib.mjs, geo_clear.mjs).
//   PANTHEON=TheBrineKing,Ralakesh,up node audit.mjs <build.xml> <stage|final> [act]   -> audit/<build>.json + summary lines
// Sections: single-target damage, screen clear (geometry), mana / life cost while holding each skill, self-damage, hits to die per
// damage type, 7-projectile volley per type, ailments with immunities, pinnacle / uber boss presets (PoB Data/BossSkills.lua),
// 4-5 overlapping ground explosions + ground DoT, reflect, movement skill cost by level, shrines (PoB buff*Shrine configs).
// ASSUMPTIONS beyond ail_lib.mjs: an explosion = one monster hit of the area (fire; also chaos), 4.5 overlap at once; ground DoT while
// standing = 90% of a monster hit per second (fire for burning ground, chaos for caustic / desecrated), as an ignite of a normal hit;
// stage monsters are L+5 (user's scenario), finals T16 (83). Campaign immunities = plan2 of campaign_sim2.mjs at that level / act.
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { setEnemy, measureTypes, ailStats, immunities, hit0, MIX, TYPES, stripFlaskAvoid } from "../lib/ail_lib.mjs";
import { shapeOf, screenTime, passes } from "../lib/geo_clear.mjs";
import { flaskMana } from "../lib/flaskmana.mjs";
import { pickClearGroup, pickMoveGroup } from "../lib/groups.mjs";
import { bn } from "../lib/paths.mjs";
const [f, mode, actS] = process.argv.slice(2);
const xml = fs.readFileSync(f, "utf8");
const L = Number(xml.match(/<Build [^>]*level="(\d+)"/)[1]);
const M = mode === "final" ? 83 : Math.min(L + 5, 84);
const act = Number(actS || 10);
const [pMaj = "None", pMin = "None", pUp = ""] = (process.env.PANTHEON || (mode === "final" ? "TheBrineKing,Ralakesh,up" : "None,None")).split(",");
let IM = immunities(xml, { pantheon: mode === "final" ? { major: pMaj, minor: pMin, upgraded: pUp === "up" } : { major: act >= 7 ? "Arakaali" : "None", minor: act >= 9 ? "Garukhan" : act >= 6 ? "Abberath" : "None" } });
if (mode !== "final") { if (L >= 4) IM.reactive.Freeze = true; if (L >= 6) { IM.reactive.Ignite = true; IM.during.Shock = true; } if (L >= 8) { IM.reactive.Bleed = true; IM.reactive.CB = true; } }
const ip = (T, x, geo) => { for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [a, va] = T[i - 1], [b, vb] = T[i], t = (x - a) / (b - a); return geo ? va * Math.pow(vb / va, t) : va + (vb - va) * t; } return T[T.length - 1][1]; };
const LIFE = [[1, 15], [10, 55], [20, 152], [30, 359], [40, 783], [50, 1629], [60, 3279], [68, 5642], [70, 6449], [83, 15149], [90, 21000]];
const MAG = [[1, 0.5], [10, 0.53], [20, 0.57], [30, 0.61], [40, 0.64], [50, 0.68], [60, 0.72], [68, 0.75], [100, 0.75]];
const RAR = [[1, 0.33], [10, 0.42], [20, 0.52], [30, 0.62], [40, 0.72], [50, 0.82], [60, 0.92], [68, 1.0], [100, 1.0]];
const pob = await connect();
const g = (t, k) => { const m = t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)); return m ? Number(m[1]) : 0; };
const read = async (fl) => { let t = ""; for (const x of fl) t += await pob.call("export_full_stats", { filter: x }); return t; };
const cfg = async (o) => { for (const [k, v] of Object.entries(o)) await pob.call("set_config", { config_name: k, value: v }); };
const out = { build: f, mode, L, M, act, pantheon: mode === "final" ? `${pMaj}+${pMin}${pUp ? " (улучшены)" : ""}` : "кампания: базовые души" };
await pob.call("lua_load_build", { build_name: bn(f) });
const setup = await pob.call("get_skill_setup", { main_only: false });
const groups = setup.split("**Group ").slice(1).map((b) => ({ i: Number(b.match(/^(\d+)/)[1]), label: (b.match(/Label: ([^\n]+)/) || [, ""])[1].trim(), gems: [...b.matchAll(/^\s+\d+\. (.+?) \(/gm)].map((m) => m[1]), levels: [...b.matchAll(/^\s+\d+\. .+? \(Level (\d+)/gm)].map((m) => Number(m[1])) }));
const mainIdx = Number((xml.match(/<Build [^>]*mainSocketGroup="(\d+)"/) || [, 1])[1]);
const mainG = groups.find((x) => x.i === mainIdx) || groups[0]; // the build's own main skill (PoB mainSocketGroup)
const clearG = pickClearGroup(groups, mainG.i), moveG = pickMoveGroup(groups);
// ---- pinnacle / uber presets first (fresh config: preset placeholders must not be overridden by explicit enemy damage)
if (mode === "final") {
  out.slams = [];
  for (const tier of ["Pinnacle", "Uber"]) {
    await cfg({ enemyIsBoss: tier });
    for (const p of ["Atziri Flameblast", "Shaper Ball", "Shaper Slam", "Shaper Beam", "Sirus Meteor", "Exarch Ball", "Eater Beam", "Maven Fireball", "Maven Memory Game"]) {
      await cfg({ presetBossSkills: p });
      const t = await read(["NumberOf", "TakenHit"]);
      out.slams.push({ tier, preset: p, ndh: g(t, "NumberOfDamagingHits"), taken: g(t, "totalTakenHit") });
    }
    await cfg({ presetBossSkills: "None" });
  }
  await pob.call("lua_load_build", { build_name: bn(f) });
} else {
  await cfg({ enemyIsBoss: "Boss", enemyLevel: M, resistancePenalty: act <= 5 ? 0 : -30 });
  const t = await read(["NumberOf"]);
  out.actBoss = { ndh: g(t, "NumberOfDamagingHits"), tnh: g(t, "TotalNumberOfHits") };
}
await cfg({ enemyIsBoss: "None", enemyLevel: M, ...(mode === "final" ? {} : { resistancePenalty: act <= 5 ? 0 : -30 }) });
await setEnemy(pob, M, "normal");
// ---- damage
await pob.call("set_main_skill", { group_index: "main" });
const main = await read(["CombinedDPS", "TotalDPS", "Average", "Speed", "Mana", "Life", "Leech", "Cost", "NetLifeRegen", "TotalBuildDegen", "SelfHit", "EHP", "Unreserved"]);
const rare = ip(LIFE, M, true) * (1 + ip(RAR, M)) * 1.5, magic = ip(LIFE, M, true) * (1 + ip(MAG, M));
await cfg({ enemyIsBoss: "Boss" }); await setEnemy(pob, M, "boss");
const bossT = await read(["CombinedDPS"]);
await cfg({ enemyIsBoss: "None" }); await setEnemy(pob, M, "normal");
out.damage = { main: mainG.gems[0], dpsNormal: g(main, "CombinedDPS"), dpsBoss: g(bossT, "CombinedDPS"), rareSeconds: rare / Math.max(g(main, "CombinedDPS"), 1), bossSeconds: (mode === "final" ? 30 : 20) * rare / Math.max(g(bossT, "CombinedDPS"), 1) };
// ---- resource while holding each skill (mana / life), stage: + two mana flasks
const flask = mode === "final" ? 0 : flaskMana(L);
const res = async (gr) => {
  await pob.call("set_main_skill", { group_index: gr.i });
  const t = await read(["ManaCost", "ManaPerSecondCost", "ManaRegenRecovery", "ManaLeechGainRate", "ManaUnreserved", "LifeCost", "LifePerSecondCost", "LifeRegenRecovery", "LifeLeechGainRate", "Speed", "HitSpeed", "Average", "Chain", "Projectile", "Pierce", "AreaOfEffect", "CombinedDPS"]);
  const cost = g(t, "ManaPerSecondCost"), inc = g(t, "ManaRegenRecovery") + g(t, "ManaLeechGainRate"), pool = g(t, "ManaUnreserved");
  const lc = g(t, "LifePerSecondCost"), linc = g(t, "LifeRegenRecovery") + g(t, "LifeLeechGainRate");
  return {
    i: gr.i, skill: gr.gems[0], label: gr.label, manaCost: g(t, "ManaCost"), manaPerSec: cost, manaIn: inc, manaFree: pool, payable: g(t, "ManaCost") <= pool,
    sustain: cost > 0 ? Math.min(1, inc / cost) : 1, oomSeconds: cost > inc ? (pool + flask) / (cost - inc) : Infinity,
    lifePerSec: lc, lifeIn: linc, lifeSustain: lc > 0 ? Math.min(1, linc / lc) : 1,
    e: { hit: g(t, "AverageHit") || g(t, "AverageDamage"), rate: g(t, "HitSpeed") || g(t, "Speed"), proj: g(t, "ProjectileCount"), chain: g(t, "ChainMax"), pierce: g(t, "PierceCount"), radius: g(t, "AreaOfEffectRadiusMetres") },
  };
};
out.resource = [];
for (const gr of [mainG, clearG, moveG].filter(Boolean)) out.resource.push(await res(gr));
await pob.call("set_main_skill", { group_index: "main" });
// ---- clear (geometry, magic monsters of M)
if (clearG) { const r = out.resource.find((x) => x.i === clearG.i) || out.resource.find((x) => x.label === clearG.label); const st = screenTime(clearG.gems[0], clearG.gems, r.e, magic); out.clear = { skill: clearG.gems[0], arc: st.shape.arc, reach: st.shape.reach, pass: passes(st.shape), screenSeconds: st.T }; }
// ---- self damage
out.self = { netLifeRegen: g(main, "NetLifeRegen"), buildDegen: g(main, "TotalBuildDegen"), selfHit: g(main, "SelfHitDamage"), life: g(main, "Life") };
// ---- hits per type, ailments
const ty = await measureTypes(pob, M);
const st = stripFlaskAvoid(await ailStats(pob), IM);
out.hits = { H: ty.H, N: ty.N, pool: st.pool, life: st.life };
const h = hit0(M), R = h * 1.5 * 1.5; // rare (x1.5) crit (x1.5) hit, the worst common case
const shockE = Math.min(0.5, 0.5 * Math.pow(R * st.hitLightning / st.life, 0.4) * st.SelfShockEffect * IM.shockEff);
const freezeS = Math.min(3, 6 * R * st.hitCold / st.life) * st.SelfFreezeDuration;
const ignitePct = 0.9 * R * st.dotFire * st.SelfIgniteEffect * IM.dotTaken * 4 * st.SelfIgniteDuration * IM.igniteDur / st.pool;
const bleedPct = 0.7 * h * 1.5 * st.dotPhysical * st.SelfBleedEffect * IM.dotTaken * 3 * 5 * st.SelfBleedDuration / st.pool;
const prot = (a, base) => IM.freezeImmune && a === "Freeze" ? "иммунитет (пантеон)" : IM.reactive[a] ? "снимается флаконом за 0,5 с" : IM.during[a] ? `иммунитет флакона ${mode === "final" ? 80 : 60}% времени` : base >= 1 ? "иммунитет" : base > 0 ? `избегание ${Math.round(base * 100)}%` : "нет";
out.ailments = {
  shock: { worst: shockE, protection: prot("Shock", st.avoidShock) },
  freeze: { worstSeconds: freezeS < 0.3 ? 0 : freezeS, protection: prot("Freeze", st.avoidFreeze) },
  ignite: { worstPoolPct: ignitePct, protection: prot("Ignite", st.avoidIgnite) },
  bleedMoving: { worstPoolPct: bleedPct * (IM.bleedMove / 3), protection: prot("Bleed", st.avoidBleed) },
  corruptedBlood: { protection: IM.cb ? "иммунитет (мастерство)" : IM.reactive.CB ? "снимается флаконом" : IM.during.CB ? "флакон во время действия" : "нет" },
};
// ---- ground: 4-5 overlapping explosions (one combined hit) and ground DoT while standing
out.ground = {};
for (const t of ["Fire", "Chaos"]) {
  await setEnemy(pob, M, "normal", t, 4.5);
  const x = await read(["NumberOf"]);
  out.ground["explosions4.5_" + t] = { ndh: g(x, "NumberOfDamagingHits"), survive: g(x, "NumberOfDamagingHits") >= 1 };
}
await setEnemy(pob, M, "normal");
const regen = st.regen;
for (const [name, dot] of [["burning", st.dotFire], ["caustic", st.dotChaos]]) {
  const dps = 0.9 * h * dot * IM.dotTaken - regen;
  out.ground[name] = { dpsNet: dps, secondsToDie: dps > 0 ? (name === "caustic" ? st.lifeU + st.manaU * (st.mom > 0 ? 1 : 0) : st.pool) / dps : Infinity };
}
// ---- volley per type (7 projectiles, attacks and spells), mix of pack types
out.volley = {};
let seed = 99; const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
for (const kind of ["Projectile", "Spell"]) {
  await cfg({ enemyDamageType: kind });
  let mix = 0, worst = { t: "", p: 0 };
  for (const t of TYPES) {
    await setEnemy(pob, M, "normal", t);
    const x = await read(["NumberOf", "Chance", "Suppression"]);
    const ndh = g(x, "NumberOfDamagingHits"), notHit = kind === "Projectile" ? g(x, "ProjectileNotHitChance") / 100 : g(x, "EffectiveSpellDodgeChance") / 100;
    const block = (kind === "Projectile" ? g(x, "ProjectileBlockChance") : g(x, "SpellProjectileBlockChance") || g(x, "SpellBlockChance")) / 100;
    const supp = kind === "Spell" ? Math.min(1, g(x, "EffectiveSpellSuppressionChance") / 100) : 0, se = g(x, "SpellSuppressionEffect") / 100 || 0.4;
    let dead = 0; for (let s = 0; s < 6000; s++) { let d = 0; for (let i = 0; i < 7; i++) { if (rnd() < notHit || rnd() < block) continue; let hh = (0.8 + 0.4 * rnd()) * (rnd() < 0.05 ? 1.5 : 1) / 1.025; if (rnd() < supp) hh *= 1 - se; d += hh; } if (d >= ndh) dead++; }
    const p = dead / 6000; mix += MIX[t] * p; if (p > worst.p) worst = { t, p };
  }
  out.volley[kind] = { mix, worst };
}
await cfg({ enemyDamageType: "Average" }); await setEnemy(pob, M, "normal");
// ---- reflect (spells: per-type hits; attacks: resistance probe as reflect2.mjs) of the main and clear skills
out.reflect = [];
let mx = await read(["MaximumHitTaken", "BaseTakenHitMult", "LifeRegenRecovery"]);
for (const gr of [mainG, clearG].filter(Boolean)) {
  await pob.call("set_main_skill", { group_index: gr.i });
  const b = await read(["Average", "TotalDPS", "Leech"]);
  const D0 = g(b, "TotalDPS"), hit = g(b, "AverageHit") || g(b, "AverageDamage"), rec = g(mx, "LifeRegenRecovery") + g(b, "LifeLeechGainRate");
  let hb = ""; for (const t of TYPES) hb += await pob.call("export_full_stats", { filter: t + "HitAverage" });
  const share = {}; const sum = TYPES.reduce((a, t) => a + g(hb, t + "HitAverage"), 0);
  if (sum > 0) for (const t of ["Physical", "Lightning", "Cold", "Fire"]) share[t] = g(hb, t + "HitAverage") / sum;
  else {
    for (const el of ["Lightning", "Cold", "Fire"]) { await cfg({ [`enemy${el}Resist`]: 75 }); share[el] = Math.max(0, (D0 - g(await read(["TotalDPS"]), "TotalDPS")) / (D0 * 0.75)); await cfg({ [`enemy${el}Resist`]: 0 }); }
    await cfg({ MapPrefix1: "Armoured", multiplierMapModTier: "HIGH" }); share.Physical = Math.max(0, (D0 - g(await read(["TotalDPS"]), "TotalDPS")) / (D0 * 0.4)); await cfg({ MapPrefix1: "NONE" });
  }
  for (const [r, types, key] of [["Mirrored", ["Lightning", "Cold", "Fire"], "Elemental"], ["Punishing", ["Physical"], "Physical"]]) {
    const p = 1 - IM.reflect[key];
    const one = Math.max(...types.map((t) => 0.18 * hit * (share[t] || 0) * p / Math.max(g(mx, t + "MaximumHitTaken"), 1)));
    const ps = types.reduce((a, t) => a + 0.18 * D0 * (share[t] || 0) * p * (g(mx, t + "BaseTakenHitMult") || 1), 0);
    out.reflect.push({ skill: gr.gems[0], map: r, prevented: IM.reflect[key], oneHitVsMax: one, perSecVsRecovery: ps / Math.max(rec, 1) });
  }
}
await pob.call("set_main_skill", { group_index: "main" });
// ---- movement: cost by gem level (PoB gem data), what the level gives
if (moveG) out.movement = { gems: moveG.gems.map((n, i) => ({ gem: n, level: moveG.levels[i] })) };
// ---- shrines (finals and the last stage): DPS, EHP, mana sustain of the main skill
if (mode === "final" || L >= 60) {
  const base = await read(["CombinedDPS", "TotalEHP", "ManaPerSecondCost", "ManaRegenRecovery", "ManaLeechGainRate"]);
  out.shrines = [];
  for (const s of ["Acceleration", "Brutal", "Diamond", "Echoing", "Gloom", "GreaterFreezing", "GreaterShocking", "Impenetrable", "Massive", "Replenishing", "Resistance", "Resonating"]) {
    await cfg({ [`buff${s}Shrine`]: true });
    const t = await read(["CombinedDPS", "TotalEHP", "ManaPerSecondCost", "ManaRegenRecovery", "ManaLeechGainRate"]);
    await cfg({ [`buff${s}Shrine`]: false });
    const cost = g(t, "ManaPerSecondCost"), inc = g(t, "ManaRegenRecovery") + g(t, "ManaLeechGainRate");
    out.shrines.push({ shrine: s, dps: g(t, "CombinedDPS") / Math.max(g(base, "CombinedDPS"), 1), ehp: g(t, "TotalEHP") / Math.max(g(base, "TotalEHP"), 1), manaSustain: cost > 0 ? inc / cost : 9, manaSustainBase: g(base, "ManaPerSecondCost") > 0 ? (g(base, "ManaRegenRecovery") + g(base, "ManaLeechGainRate")) / g(base, "ManaPerSecondCost") : 9 });
  }
}
fs.mkdirSync("audit", { recursive: true });
fs.writeFileSync(`audit/${f.replace(".xml", "")}.json`, JSON.stringify(out, null, 1));
const pct = (x) => `${(x * 100).toFixed(0)}%`;
console.log(`== ${f} (ур. ${L}, монстры ${M})`);
console.log(`  урон: ${out.damage.main} ${(out.damage.dpsNormal / 1e3).toFixed(1)}k (босс-конфиг ${(out.damage.dpsBoss / 1e3).toFixed(1)}k), редкий ${out.damage.rareSeconds.toFixed(2)} с, босс ${out.damage.bossSeconds.toFixed(1)} с | клир: ${out.clear ? `${out.clear.skill} ${out.clear.arc}° ${(+out.clear.reach).toFixed(1)} м ${out.clear.pass ? "ок" : "НЕ ПРОХОДИТ"} ${out.clear.screenSeconds.toFixed(2)} с/экран` : "нет связки"}`);
console.log(`  ресурс: ${out.resource.map((r) => `${r.label || r.skill}: мана ${r.payable ? "" : "НЕ ОПЛАЧИВАЕТСЯ "}${pct(r.sustain)}${r.oomSeconds < Infinity ? ` (OOM ${r.oomSeconds.toFixed(0)} с${flask ? " с флаконами" : ""})` : ""}${r.lifePerSec > 0 ? `, жизнь ${pct(r.lifeSustain)}` : ""}`).join(" | ")}`);
console.log(`  самоурон: регенерация нетто ${out.self.netLifeRegen.toFixed(0)}/с, свой дегенерат ${out.self.buildDegen.toFixed(0)}, по себе ${out.self.selfHit.toFixed(0)}`);
console.log(`  удары до смерти: ${TYPES.map((t) => `${t} ${ty.H[t].toFixed(1)}`).join(", ")}${out.actBoss ? ` | босс акта: попаданий до смерти ${out.actBoss.ndh.toFixed(1)}` : ""}`);
console.log(`  залп 7: стрелы ${pct(out.volley.Projectile.mix)} (худший ${out.volley.Projectile.worst.t} ${pct(out.volley.Projectile.worst.p)}), заклинания ${pct(out.volley.Spell.mix)} (худший ${out.volley.Spell.worst.t} ${pct(out.volley.Spell.worst.p)})`);
console.log(`  ailment'ы (редкий крит): шок ${pct(out.ailments.shock.worst)} [${out.ailments.shock.protection}], заморозка ${out.ailments.freeze.worstSeconds.toFixed(1)} с [${out.ailments.freeze.protection}], поджог ${pct(out.ailments.ignite.worstPoolPct)} пула [${out.ailments.ignite.protection}], кровь на бегу ${pct(out.ailments.bleedMoving.worstPoolPct)} [${out.ailments.bleedMoving.protection}], CB [${out.ailments.corruptedBlood.protection}]`);
console.log(`  взрывы 4–5 в точке: огонь ${out.ground["explosions4.5_Fire"].survive ? "живой" : "СМЕРТЬ"} (${out.ground["explosions4.5_Fire"].ndh.toFixed(2)}), хаос ${out.ground["explosions4.5_Chaos"].survive ? "живой" : "СМЕРТЬ"} (${out.ground["explosions4.5_Chaos"].ndh.toFixed(2)}) | стоять на горящей земле ${out.ground.burning.secondsToDie === Infinity ? "∞" : out.ground.burning.secondsToDie.toFixed(1) + " с"}, на едкой ${out.ground.caustic.secondsToDie === Infinity ? "∞" : out.ground.caustic.secondsToDie.toFixed(1) + " с"}`);
console.log(`  отражение: ${out.reflect.map((r) => `${r.skill.split(" ")[0]} ${r.map} защита ${pct(r.prevented)}: удар ×${r.oneHitVsMax.toFixed(2)}, в сек ×${r.perSecVsRecovery.toFixed(1)}`).join(" | ")}`);
if (out.slams) console.log(`  слэмы (попаданий до смерти): ${out.slams.map((s) => `${s.tier[0]}:${s.preset} ${s.ndh.toFixed(2)}${s.ndh < 1 ? "!" : ""}`).join(", ")}`);
if (out.shrines) console.log(`  шрайны: ${out.shrines.map((s) => `${s.shrine} DPS×${s.dps.toFixed(2)} EHP×${s.ehp.toFixed(2)} мана ${pct(Math.min(s.manaSustain, 9))}`).join("; ")}`);
pob.close(); process.exit(0);
