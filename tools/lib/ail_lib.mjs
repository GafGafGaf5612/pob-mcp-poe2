// Element-aware hits and ailments on you (shock, freeze, ignite, bleed, corrupted blood) + reflect, for map_run2 / campaign_sim2.
//
// What PoB gives (per build, per monster level / map mods):
//   - hits to die per damage TYPE: PoB's normal-monster config is physical only (ConfigOptions.lua:2121), so we set the enemy damage
//     to one type at a time (enemy<Type>Damage = monsterDamageTable[M] * 1.5, the same size PoB uses) and read TotalNumberOfHits /
//     NumberOfDamagingHits; map mods (Savage etc.) still apply on top (checked: cold 739 -> 924 with Savage);
//   - ailment stats on you: <Ailment>AvoidChance, Self<Ailment>Effect / Duration (CalcDefence.lua:1640-1700), <Type>BaseTakenHitMult
//     (hit mitigation), <Type>TakenDotMult (DoT mitigation), Life (ailment threshold), ES, MoM (sharedMindOverMatter), regen.
// What PoB does not model and is computed here (formulas from the game, constants from PoB Data.lua:262-267, CalcSetup.lua:651):
//   shock effect = 50% * (damage / threshold)^0.4, cap 50%, ignored below 5%, 2 s;  freeze = 0.06 s per 1% of threshold as cold
//   damage, cap 3 s, ignored below 0.3 s;  ignite = 90% of the hit's fire damage per second for 4 s (DoT mitigation);
//   bleed = 70% of the hit's physical damage per second for 5 s, x3 while you move (only the strongest bleed / ignite counts);
//   reflect: PoB does not parse "Prevent +X% of Reflected Damage" (masteries, Yugul) — summed here, capped at 100%.
// ASSUMPTIONS (identical for all builds; printed in the reports):
//   A1 pack damage type: physical 50%, fire / cold / lightning 13% each, chaos 11% (a pack is one type);
//   A2 an elemental pack applies its ailment with 10% per landed hit + Empowered map mod; crits (5%, Deadliness 20%) always apply it;
//      Conflagrating: every landed hit ignites with all its damage;
//   A3 a quarter of the physical packs can bleed you, 20% per landed hit; you move half of the bleed duration (x2 on average);
//   A4 Corrupted Blood comes from 5% of packs (Corrupted bloodline / some bosses); with no immunity each landed hit adds a stack
//      (max 10), a stack = 1.7% of the monster's hit per second (poewiki: ~1.7% of average monster damage), lasts the fight + 4 s;
//   A5 utility flask "Immunity to X during Effect": up 80% of the time on maps (kill charges), 50% on bosses;
//      "Grants Immunity to X if used while X": you react in 0.5 s (the ailment lasts 0.5 s), the flask has charges;
//   A6 while frozen the pack keeps hitting at its normal rate; you can still use flasks.
import fs from "node:fs";
import { data } from "./paths.mjs";
export const TYPES = ["Physical", "Fire", "Cold", "Lightning", "Chaos"];
export const MIX = { Physical: 0.5, Fire: 0.13, Cold: 0.13, Lightning: 0.13, Chaos: 0.11 };
export const THREAT = Number(process.env.THREAT || 1); // sensitivity: scales ailment / bleed / CB frequencies (0.5, 1, 2)
export const REACT = 0.5;
const DMG = JSON.parse(fs.readFileSync(data("monster_dmg.json"), "utf8"));
export const hit0 = (M) => Math.round(DMG[Math.min(Math.max(M, 1), 100) - 1] * 1.5);
const gnum = (t, k) => { const m = t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)); return m ? Number(m[1]) : NaN; };
const g0 = (t, k) => { const v = gnum(t, k); return Number.isFinite(v) ? v : 0; };
async function read(pob, filters) { let t = ""; for (const x of filters) t += await pob.call("export_full_stats", { filter: x }); return t; }

// explicit enemy damage (the config cannot be reset to its placeholder, so we always set all five types)
export async function setEnemy(pob, M, mode, only, k = Number(process.env.HITK || 1)) { // k: hit size calibration (campaign)
  const h = Math.round(hit0(M) * k), b = Math.round(DMG[Math.min(Math.max(M, 1), 100) - 1] * 1.5 * (4 / 4.4) * k);
  const v = {};
  for (const t of TYPES) v[t] = only ? (t === only ? h : 0) : mode === "boss" ? (t === "Chaos" ? Math.round(b / 2.5) : b) : t === "Physical" ? h : 0;
  for (const t of TYPES) await pob.call("set_config", { config_name: `enemy${t}Damage`, value: v[t] });
}

// per-type hits to die for normal monsters at the current config (map mods etc. already set by the caller); restores normal damage
export async function measureTypes(pob, M) {
  const H = {}, N = {};
  for (const t of TYPES) {
    await setEnemy(pob, M, "normal", t);
    const x = await read(pob, ["NumberOf"]);
    H[t] = g0(x, "TotalNumberOfHits"); N[t] = g0(x, "NumberOfDamagingHits");
  }
  await setEnemy(pob, M, "normal");
  return { H, N };
}

// ailment-related stats at the current config
export async function ailStats(pob) {
  const x = await read(pob, ["Avoid", "Self", "TakenDot", "BaseTakenHitMult", "Life", "EnergyShield", "ManaUnreserved", "sharedMind", "EHP", "OnHelmet"]);
  const s = { helmetArmour: g0(x, "ArmourOnHelmet") > g0(x, "EvasionOnHelmet"), life: g0(x, "Life"), lifeU: g0(x, "LifeUnreserved") || g0(x, "Life"), es: g0(x, "EnergyShield"), manaU: g0(x, "ManaUnreserved"), mom: g0(x, "sharedMindOverMatter") / 100, regen: g0(x, "LifeRegenRecovery") };
  for (const a of ["Shock", "Freeze", "Chill", "Ignite", "Bleed", "Poison"]) s["avoid" + a] = g0(x, a + "AvoidChance") / 100;
  for (const k of ["SelfShockEffect", "SelfShockDuration", "SelfFreezeDuration", "SelfIgniteDuration", "SelfIgniteEffect", "SelfBleedDuration", "SelfBleedEffect"]) s[k] = (Number.isFinite(gnum(x, k)) ? gnum(x, k) : 100) / 100;
  for (const t of TYPES) { s["hit" + t] = Number.isFinite(gnum(x, t + "BaseTakenHitMult")) ? gnum(x, t + "BaseTakenHitMult") : 1; s["dot" + t] = Number.isFinite(gnum(x, t + "TakenDotMult")) ? gnum(x, t + "TakenDotMult") : 1; }
  // pool against non-chaos damage: ES first, then life with Mind over Matter taking a share from unreserved mana
  s.pool = s.es + (s.mom > 0 ? Math.min(s.lifeU / (1 - s.mom), s.lifeU + s.manaU) : s.lifeU);
  return s;
}

// immunities that PoB does not model (or models as permanent): flasks, masteries, pantheon (campaign = base soul only)
// spec.pantheon: { major, minor, upgraded } ; spec.uptime: { map, boss }
export function immunities(xml, spec = {}) {
  const im = { during: {}, reactive: {}, cb: false, reflect: { Physical: 0, Elemental: 0 }, shockEff: 1, igniteDur: 1, bleedMove: 2, dotTaken: 1, freezeImmune: false, notes: [] };
  const items = Object.fromEntries([...xml.matchAll(/<Item id="(\d+)"[^>]*>([\s\S]*?)<\/Item>/g)].map((m) => [m[1], m[2]]));
  const setId = (xml.match(/<Items [^>]*activeItemSet="(\d+)"/) || [, "1"])[1];
  const set = ([...xml.matchAll(/<ItemSet [^>]*id="(\d+)"[^>]*>([\s\S]*?)<\/ItemSet>/g)].find((m) => m[1] === setId) || [, , xml])[2];
  const AIL = { "Freeze": /Freeze/, "Shock": /Shock/, "Ignite": /Ignite/, "Bleed": /Bleeding/, "CB": /Corrupted Blood/ };
  for (const s of set.match(/<Slot [^>]*>/g) || []) {
    const a = Object.fromEntries([...s.matchAll(/(\w+)="([^"]*)"/g)].map((m) => [m[1], m[2]]));
    if (!/^Flask/.test(a.name || "") || a.itemId === "0") continue;
    const t = items[a.itemId] || "";
    for (const line of t.split("\n")) {
      for (const [k, re] of Object.entries(AIL)) {
        if (!re.test(line)) continue;
        if (/Immunity to .* during Effect/.test(line)) im.during[k] = true;
        else if (/Grants Immunity to .* if used while/.test(line) || /Removes .*(Bleeding|Burning|Corrupted)/.test(line)) im.reactive[k] = true;
      }
    }
  }
  // Use the active tree spec: guides contain several Specs and the first one may be empty.
  const activeSpec = Number((xml.match(/<Tree [^>]*activeSpec="(\d+)"/) || [, 1])[1]);
  const specs = [...xml.matchAll(/<Spec [^>]*>/g)].map((m) => m[0]);
  const active = specs[activeSpec - 1] || specs[0] || "";
  const sp = (active.match(/masteryEffects="([^"]*)"/) || [, ""])[1];
  const eff = new Set([...sp.matchAll(/\{\d+,(\d+)\}/g)].map((m) => m[1]));
  if (eff.has("9074")) { im.cb = true; im.notes.push("CB: Protection Mastery"); }
  if (eff.has("19422")) { im.reflect.Physical += 0.5; im.reflect.Elemental += 0.5; }
  if (eff.has("62782")) im.reflect.Physical += 0.6;
  if (eff.has("4119")) im.reflect.Elemental += 0.6;
  if (eff.has("43258")) im.bleedHelmet = true; // immune to bleeding if helmet armour > evasion (checked by the caller)
  const p = spec.pantheon || {};
  if (p.minor === "Yugul") { im.reflect.Physical += 0.5; im.reflect.Elemental += 0.5; }
  if (p.minor === "Garukhan") im.shockEff *= 0.4;
  if (p.minor === "Abberath") im.igniteDur *= 0.4;
  // Ralakesh and Drek are alternative souls of the same minor god; do not grant both.
  if (p.minor === "Ralakesh") { im.bleedMove = 1; im.physDotMove = 0.75; }
  if (p.major === "Arakaali") im.dotTaken *= 0.9;
  if (p.major === "TheBrineKing" && p.upgraded) im.freezeImmune = true;
  if (p.major === "Solaris" && p.upgraded) im.critAil = 0.5; // Infernal King: 50% chance to avoid ailments from crits
  im.reflect.Physical = Math.min(1, im.reflect.Physical); im.reflect.Elemental = Math.min(1, im.reflect.Elemental);
  return im;
}

// one encounter: k raw hits of a pack of type `type`, w = hit multiplier (rare 1.5), t = fight seconds, ctx = {M, mods, boss}
// returns the pool fraction lost (death if >= 1 after recovery) and which ailments landed
export function encounterLoss(st, ty, im, k, w, t, ctx, rnd) {
  const { H, N } = ty, mods = ctx.mods || [];
  const multi = ctx.type === "Boss";                   // boss: PoB's boss config (all elements in one hit), ailments of each element
  const types = multi ? ["Fire", "Cold", "Lightning"] : [ctx.type];
  const Hraw = Math.max(multi ? ctx.Hb : H[ctx.type], 0.01), land = Math.min(1, Math.max(multi ? ctx.Nb : N[ctx.type], 0.01) / Hraw);
  // Monster base crit multiplier is 130% (Misc.lua), Deadliness is +400% chance / +45% multi.
  const dead = mods.includes("of Deadliness"), crit = dead ? 0.25 : 0.05, cm = dead ? 1.75 : 1.3, nonCrit = 1 / (1 + crit * (cm - 1));
  const emp = mods.includes("Empowered") ? 0.2 : 0, conf = mods.includes("Conflagrating");
  const up = (ctx.up ?? (ctx.boss ? 0.5 : 0.8)) * (mods.includes("of Transience") ? 0.6 : 1); // buffs expire 70% faster
  const h0 = hit0(ctx.M) * (ctx.dmgMult || 1) * (multi ? 4 / 4.4 : 1);
  const rate = k / Math.max(t, 0.5);
  let loss = 0, shockUntil = -1, shockE = 0, ign = 0, bleed = 0, cb = 0, extra = 0, frozen = 0;
  const tags = new Set();
  const immune = (a) => (im.during[a] && rnd() < up);
  const ailChance = (0.1 + emp) * THREAT;
  const bleedPack = ctx.type === "Physical" && ctx.bleedPack;
  const cbPack = ctx.cbPack && !im.cb && !immune("CB");
  for (let i = 0; i < k + extra; i++) {
    const at = (i / Math.max(k, 1)) * t;
    const isCrit = rnd() < crit;
    const var_ = (0.8 + 0.4 * rnd()) * (isCrit ? cm : 1) * nonCrit * w;
    if (rnd() >= land) continue;                       // avoided (evasion, block, ...): raw-hit units are already in Hraw
    const shockMul = at <= shockUntil ? 1 + shockE : 1;
    loss += (var_ / land / Hraw) * shockMul;           // a landed hit costs 1/land raw-hit units on average
    const R = h0 * var_;                               // raw (pre-mitigation) damage of this hit, per damage type
    const ailCrit = isCrit && !(im.critAil && rnd() < im.critAil);
    if (cbPack) { cb = Math.min(cb + 1, im.cbCap || 10); tags.add("CB"); }
    for (const type of types) {
      if (type === "Lightning" && (ailCrit || rnd() < ailChance) && rnd() >= st.avoidShock && !immune("Shock")) {
        // Shock is calculated from the RAW hit, not after resistance (CalcOffence.lua:5475).
        const e = 0.5 * Math.pow(R / Math.max(st.life, 1), 0.4) * st.SelfShockEffect * im.shockEff;
        if (e >= 0.05) { shockE = Math.max(shockE, Math.min(0.5, e)); shockUntil = at + (im.reactive.Shock ? REACT : 2 * st.SelfShockDuration); tags.add("shock"); }
      }
      if (type === "Cold" && (ailCrit || rnd() < ailChance) && rnd() >= st.avoidFreeze && !im.freezeImmune && !immune("Freeze")) {
        // Freeze duration is from the RAW hit; the 0.3/3 s clamp applies after duration modifiers.
        const dMod = 6 * R / Math.max(st.life, 1) * st.SelfFreezeDuration;
        if (dMod >= 0.3 && frozen < 1) {
          const d = im.reactive.Freeze ? Math.min(REACT, dMod) : Math.min(3, dMod);
          extra += Math.round(d * rate); frozen++; tags.add("freeze");
        }
      }
      if ((type === "Fire" && (ailCrit || rnd() < ailChance)) && rnd() >= st.avoidIgnite && !immune("Ignite")) {
        const dur = im.reactive.Ignite ? REACT : 4 * st.SelfIgniteDuration * im.igniteDur;
        ign = Math.max(ign, 0.9 * R * st.dotFire * st.SelfIgniteEffect * im.dotTaken * dur); tags.add("ignite");
      }
    }
    if (conf && !multi && rnd() >= st.avoidIgnite && !immune("Ignite")) { // Conflagrating: all damage of every hit ignites
      const dur = im.reactive.Ignite ? REACT : 4 * st.SelfIgniteDuration * im.igniteDur;
      ign = Math.max(ign, 0.9 * R * st.dotFire * st.SelfIgniteEffect * im.dotTaken * dur); tags.add("ignite");
    }
    if (bleedPack && rnd() < 0.2 && rnd() >= st.avoidBleed && !immune("Bleed") && !(im.bleedHelmet && st.helmetArmour)) {
      const dur = im.reactive.Bleed ? REACT : 5 * st.SelfBleedDuration;
      bleed = Math.max(bleed, 0.7 * R * st.dotPhysical * st.SelfBleedEffect * im.dotTaken * im.bleedMove * (im.physDotMove || 1) * dur); tags.add("bleed");
    }
  }
  if (cb > 0) { // stacks build up during the fight (average half) and stay 4 s after it; reactive flask clears them
    const sec = im.reactive.CB ? REACT : t / 2 + 4;
    loss += (cb * 0.017 * h0 * st.dotPhysical * im.dotTaken * sec) / Math.max(st.pool, 1);
  }
  loss += (ign + bleed) / Math.max(st.pool, 1);
  return { loss, tags };
}

// draw the pack's damage type and its bleed / corrupted-blood flags (A1, A3, A4)
export function drawPack(rnd) {
  let u = rnd(), type = "Chaos";
  for (const [t, p] of Object.entries(MIX)) { if (u < p) { type = t; break; } u -= p; }
  return { type, bleedPack: type === "Physical" && rnd() < Math.min(1, 0.25 * THREAT), cbPack: rnd() < 0.05 * THREAT };
}

// PoB counts flask immunities as permanent: when a flask gives X and PoB says 100% avoid X, take the base as 0 (conservative)
export function stripFlaskAvoid(st, im) {
  const map = { Freeze: "avoidFreeze", Shock: "avoidShock", Ignite: "avoidIgnite", Bleed: "avoidBleed" };
  for (const [a, k] of Object.entries(map)) if ((im.during[a] || im.reactive[a]) && st[k] >= 1) st[k] = 0;
  return st;
}

// reflect: your typed hit x reflected % x (1 - prevented) vs your max hit taken of that type (instant), and per second vs recovery
export function reflectCheck(hitByType, maxHit, dpsByType, rec, im, pct = 0.18) {
  const out = {};
  for (const [r, types, key] of [["Punishing", ["Physical"], "Physical"], ["Mirrored", ["Lightning", "Cold", "Fire"], "Elemental"]]) {
    const prev = im.reflect[key];
    const one = Math.max(...types.map((t) => (hitByType[t] || 0) * pct * (1 - prev) / Math.max(maxHit[t] || 1, 1)));
    const perSec = types.reduce((a, t) => a + (dpsByType[t] || 0) * pct * (1 - prev), 0) / Math.max(rec, 1);
    out[r] = { prevented: prev, oneHit: one, perSecVsRecovery: perSec };
  }
  return out;
}
