// УСТАРЕЛО (аудит 2026-11-20 против PoB 2.68.1): использовать campaign_sim2.mjs (MOFF=1) и audit.mjs. Известные расхождения этой версии:
//  - удар обычного монстра в PoB только физический (ConfigOptions.lua:2121) — стихии, хаос и сопротивления не видны;
//  - заглушка урона врага через MCP не пересчитывается при смене enemyLevel (удар уровня персонажа, а не зоны);
//  - не проверяется, что один каст вообще оплачивается (ManaCost <= ManaUnreserved; The Covenant: мана И жизнь);
//  - map_run: суффиксы "of Balance", "of Transience", "of Blinding" PoB не принимает (set_config их тихо отклонял).
// Zone run simulator for leveling: metric = experience per minute, with "do not die" as a hard constraint.
//   node zone_sim.mjs [v0=4.6]      (reads the stage builds and clear/*.json; writes zone_sim.json)
//
// Zone (assumption, same for every option): 400 m path to the boss; 16 packs on the path and 8 side packs (30 m detour each),
// a pack = 6 normal + 2 magic monsters within 3 m; 3 rare monsters with 4 escorts on the path; boss at the end.
// Monsters are 5 levels above the character (user's scenario: 4-5).
// From PoB, per stage, with enemyLevel = L+5:
//   single-target DPS of the main skill (normal enemy for rares, "Boss" config for the boss), hits to die (NumberOfDamagingHits,
//   normal and Boss config), EffectiveMovementSpeedMod, Leap Slam attack rate (if the weapon allows it).
// From clear_bench.mjs: per clear 4-link — hit, uses per second, targets per use (re-scored here at the monster level).
// Life and XP: poedb Monster_level (white life, magic +50..75%, rare +33..100%; base XP per monster level).
// XP penalty: safe zone 3 + floor(L/16); eff = max(|L-M| - safe, 0); mult = ((L+5)/(L+5+eff^2.5))^1.5 (checked vs poedb examples).
// ASSUMPTIONS (PoB does not model them; identical for all options, so they move absolute numbers more than the ranking):
//   base run speed v0 = 4.6 m/s (sensitivity 3.5 and 5.5); blink skills (Dash / Frostblink / Flame Dash share one cooldown):
//   +5 m per 3 s; Shield Charge: +100% increased movement speed while charging, 80% efficiency; Leap Slam: 6 m per leap, 90%;
//   XP: magic x2, rare x5, boss x25 of a normal monster; rare life x1.5 for mods; boss life = 20 rares; boss fight +10 s phases;
//   incoming: monsters attack every 1.5 s, half a pack attacks while you stand, a quarter while you keep moving
//   (brands, totems, orbs keep killing while you walk); rares hit x1.5 every 1.2 s; the boss every 2 s.
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { gemLevel } from "../leveling/stage.mjs";
import { bn } from "../lib/paths.mjs";
const V0 = Number(process.argv[2] || 4.6);
const LIFE = [[1, 15], [10, 55], [20, 152], [30, 359], [40, 783], [50, 1629], [60, 3279], [68, 5642], [70, 6449], [83, 15149]];
const XP = [[10, 173], [13, 297], [20, 748], [23, 1013], [27, 1437], [30, 1812], [33, 2235], [37, 2873], [40, 3407], [45, 4415], [50, 5561], [57, 7413], [60, 8265], [62, 8781], [68, 10255], [70, 10720], [73, 11388]];
const MAG = [[1, 0.5], [10, 0.53], [20, 0.57], [30, 0.61], [40, 0.64], [50, 0.68], [60, 0.72], [68, 0.75], [100, 0.75]];
const RAR = [[1, 0.33], [10, 0.42], [20, 0.52], [30, 0.62], [40, 0.72], [50, 0.82], [60, 0.92], [68, 1.0], [100, 1.0]];
const ip = (T, x, geo) => { for (let i = 1; i < T.length; i++) if (x <= T[i][0]) { const [a, va] = T[i - 1], [b, vb] = T[i], t = (x - a) / (b - a); return geo ? va * Math.pow(vb / va, t) : va + (vb - va) * t; } return T[T.length - 1][1]; };
const white = (M) => ip(LIFE, M, true), magic = (M) => white(M) * (1 + ip(MAG, M)), rare = (M) => white(M) * (1 + ip(RAR, M)) * 1.5;
const xpPen = (L, M) => { const safe = 3 + Math.floor(L / 16), eff = Math.max(Math.abs(L - M) - safe, 0); return Math.pow((L + 5) / (L + 5 + Math.pow(eff, 2.5)), 1.5); };
const AUTONOMOUS = /Brand|Totem|Orb of Storms/;
const STAGES = [
  ["Templar", "t1k.xml"], ["Templar", "t2k.xml"], ["Templar", "t3k.xml"], ["Templar", "t4k.xml"], ["Templar", "t5.xml"], ["Templar", "t6.xml"],
  ["Ranger", "r1k.xml"], ["Ranger", "r2k.xml"], ["Ranger", "r3g.xml"], ["Ranger", "r4f.xml"], ["Ranger", "r5f.xml"], ["Ranger", "r6f.xml"],
];
const ARGS = process.argv.slice(3);
if (ARGS.length) STAGES.splice(0, STAGES.length, ...ARGS.map((x) => x.split(":")));
const pob = await connect();
const g = (t, k) => Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? NaN);
const result = {};
for (const [cls, f] of STAGES) {
  const xml = fs.readFileSync(f, "utf8");
  const L = Number(xml.match(/<Build [^>]*level="(\d+)"/)[1]), M = L + 5;
  const itemText = (slot) => { const id = ((xml.match(new RegExp(`<Slot [^>]*name="${slot}"[^>]*>`)) || [""])[0].match(/itemId="(\d+)"/) || [])[1]; return id && id !== "0" ? ((xml.match(new RegExp(`<Item [^>]*id="${id}"[^>]*>([\\s\\S]*?)</Item>`)) || [, ""])[1]) : ""; };
  const w1 = itemText("Weapon 1"), w2 = itemText("Weapon 2");
  const hasShield = /Shield|Buckler|Bulwark|Hide/.test(w2) && !/Wand/.test(w2);
  const leapOk = /Staff|Sceptre|Branch|Lathi|Quarterstaff|Crank|Annihilating/.test(w1);
  await pob.call("lua_load_build", { build_name: bn(f) });
  await pob.call("set_config", { config_name: "enemyLevel", value: M });
  const read = async () => { let t = ""; for (const x of ["DPS", "NumberOf", "Speed"]) t += await pob.call("export_full_stats", { filter: x }); return t; };
  await pob.call("set_config", { config_name: "enemyIsBoss", value: "None" });
  const a = await read();
  await pob.call("set_config", { config_name: "enemyIsBoss", value: "Boss" });
  const b = await read();
  await pob.call("set_config", { config_name: "enemyIsBoss", value: "None" });
  const ms = g(a, "EffectiveMovementSpeedMod"), dps = g(a, "CombinedDPS"), dpsBoss = g(b, "CombinedDPS");
  const hits = g(a, "NumberOfDamagingHits"), hitsBoss = g(b, "NumberOfDamagingHits");
  let leapRate = 0;
  if (leapOk) {
    const gi = (await pob.call("get_skill_setup", { main_only: false })).split("**Group ").length;
    await pob.call("create_socket_group", { label: "Move", slot: "Boots", enabled: true, include_in_full_dps: false });
    for (const gm of ["Leap Slam", "Faster Attacks"]) await pob.call("add_gem", { group_index: gi, gem_name: gm, level: gemLevel(gm, L), quality: 0 });
    await pob.call("set_main_skill", { group_index: gi });
    leapRate = g(await pob.call("export_full_stats", { filter: "Speed" }), "Speed");
  }
  // movement options
  const walk = V0 * ms, blink = 5 / 3;
  const moves = [["бег", walk], ["бег + блинк", walk + blink]];
  if (hasShield) moves.push(["Shield Charge + блинк", Math.max(walk, V0 * (ms + 1.0) * 0.8) + blink]);
  if (leapOk && leapRate > 0) moves.push([`Leap Slam (${leapRate.toFixed(2)}/с) + блинк`, Math.max(walk, 6 * leapRate * 0.9) + blink]);
  // clear options re-scored at monster level M
  const clears = [];
  for (const cf of [`clear/${f.replace(".xml", "")}.json`, `clear/${f.replace(".xml", "")}_kin.json`]) {
    if (!fs.existsSync(cf)) continue;
    for (const c of JSON.parse(fs.readFileSync(cf, "utf8"))) {
      if (!c.ok || !(c.hit > 0)) continue;
      const hk = Math.max(1, Math.ceil(magic(M) / c.hit)), uses = hk * Math.ceil(8 / c.targets), T = uses / c.usesPerSec;
      const auto = AUTONOMOUS.test(c.skill);
      const stand = auto ? Math.max(0.75 + 0.4, T * 0.3) : T + 0.4; // time the player spends on the pack
      clears.push({ skill: c.skill, gems: c.gems, T, stand, auto });
    }
  }
  const xpN = ip(XP, M, true) * xpPen(L, M);
  const tRare = rare(M) / dps + 1.0, tBoss = (20 * rare(M)) / dpsBoss + 10;
  const opts = [];
  for (const c of clears) for (const [mv, v] of moves) for (const pol of ["рывок", "по пути", "всё"]) {
    const nPath = pol === "рывок" ? 4 : 16, nSide = pol === "всё" ? 8 : 0, nRare = pol === "рывок" ? 0 : 3;
    const dist = 400 + nSide * 30;
    const tMove = dist / v;
    const tPacks = (nPath + nSide) * c.stand + nRare * (tRare + c.stand * 0.5);
    const time = tMove + tPacks + tBoss;
    const xp = (nPath + nSide) * (6 + 2 * 2) * xpN + nRare * (5 + 4) * xpN + 25 * xpN;
    // survival: hits taken per encounter vs hits to die (between encounters life recovers)
    const packHits = (c.auto ? 2 : 4) * (c.auto ? c.T : c.stand) / 1.5;
    const rareHits = 1.5 * tRare / 1.2 + 2 * c.stand / 1.5;
    const bossHits = (tBoss - 10 + 5) / 2;
    const margin = Math.min(hits / Math.max(packHits, 0.01), hits / Math.max(rareHits, 0.01), hitsBoss / Math.max(bossHits, 0.01));
    opts.push({ clear: c.skill, gems: c.gems, auto: c.auto, move: mv, policy: pol, time, xpMin: xp / (time / 60), margin, tMove, tPacks, tBoss, tRare, packT: c.T });
  }
  opts.sort((p, q) => (q.margin >= 2) - (p.margin >= 2) || q.xpMin - p.xpMin);
  result[f] = { cls, L, M, ms, dps, dpsBoss, hits, hitsBoss, leapRate, hasShield, walk, xpPen: xpPen(L, M), opts };
  const top = opts.slice(0, 6);
  console.log(`\n## ${cls} ${f} L${L} vs M${M}: run x${ms.toFixed(2)} (${walk.toFixed(1)} m/s), DPS ${Math.round(dps)}, boss DPS ${Math.round(dpsBoss)}, hits to die ${hits?.toFixed(1)} / boss ${hitsBoss?.toFixed(1)}, XP penalty ${xpPen(L, M).toFixed(2)}`);
  for (const o of top) console.log(`  ${String(Math.round(o.xpMin)).padStart(7)} XP/мин  ${o.time.toFixed(0).padStart(4)} с  запас ${o.margin.toFixed(1).padStart(5)}  | ${o.clear}${o.auto ? " (сам бьёт)" : ""} | ${o.move} | ${o.policy}  [бег ${o.tMove.toFixed(0)} с, паки ${o.tPacks.toFixed(0)} с, босс ${o.tBoss.toFixed(0)} с]`);
}
fs.writeFileSync(ARGS.length ? `zone_sim_v${V0}_extra.json` : `zone_sim_v${V0}.json`, JSON.stringify(result, null, 1));
pob.close(); process.exit(0);
