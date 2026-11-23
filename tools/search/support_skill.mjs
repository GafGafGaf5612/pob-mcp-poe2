// Greedy 5-support search for one main skill, tag-filtered, with the same dpsOf() metric as the report.
//   node tools/search/support_skill.mjs <in.xml> <out.xml> [skillName]
// The build must already have the skill in its main socket group (skill_skeleton.mjs does this).
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
import { dpsOf } from "../lib/dps.mjs";

const GENERIC = [
  "Controlled Destruction", "Concentrated Effect", "Increased Area of Effect", "Efficacy", "Empower", "Inspiration",
  "Arcane Surge", "Added Fire Damage", "Added Cold Damage", "Added Lightning Damage", "Added Chaos Damage",
  "Increased Critical Strikes", "Increased Critical Damage", "Elemental Focus", "Fire Penetration", "Cold Penetration",
  "Lightning Penetration", "Spell Echo", "Unleash", "Spell Cascade", "Pinpoint", "Intensify", "Faster Casting",
  "Cruelty", "Trinity", "Physical to Lightning",
];
const MINION = ["Minion Damage", "Feeding Frenzy", "Predator", "Minion Life", "Elemental Army", "Meat Shield", "Infernal Legion", "Fresh Meat", "Minion Speed", "Void Manipulation", "Controlled Destruction", "Empower", "Cruelty"];
const ATTACK = ["Melee Physical Damage", "Brutality", "Multistrike", "Impale", "Rage", "Faster Attacks", "Elemental Damage with Attacks", "Trinity", "Nightblade", "Pulverise", "Ancestral Call", "Melee Splash", "Ruthless", "Behead", "Fortify", "Close Combat", "Shockwave", "Lifetap", "Added Fire Damage", "Added Cold Damage", "Added Lightning Damage", "Increased Critical Strikes", "Increased Critical Damage"];
const PROJECTILE = ["Greater Multiple Projectiles", "Lesser Multiple Projectiles", "Volley", "Pierce", "Fork", "Chain", "Barrage Support", "Slower Projectiles", "Returning Projectiles"];
const TRAPS = ["Trap", "Advanced Traps", "Cluster Traps", "Trap and Mine Damage", "Swift Assembly", "Blastchain Mine", "High-Impact Mine", "Minefield", "Charged Mines"];
const TOTEM = ["Spell Totem", "Ballista Totem", "Multiple Totems", "Focused Ballista"];
const DOT = ["Deadly Ailments", "Swift Affliction", "Burning Damage", "Immolate", "Combustion", "Unbound Ailments", "Efficacy", "Void Manipulation", "Controlled Destruction"];
const NO = new Set(["Damage on Full Life", "Close Combat"]);
const LVL = { Empower: 3, Enhance: 3, Enlighten: 3 };

function poolFor(skill) {
  const t = (skill?.tagString || "").toLowerCase();
  const p = new Set(skill?.isMinion ? MINION : skill?.isAttack ? ATTACK : GENERIC);
  if (/projectile/.test(t)) for (const x of PROJECTILE) p.add(x);
  if (/trap|mine/.test(t)) for (const x of TRAPS) p.add(x);
  if (/totem/.test(t)) for (const x of TOTEM) p.add(x);
  if (/dot|burning|ignite|poison|bleed/.test(t)) for (const x of DOT) p.add(x);
  return [...p].filter((x) => !NO.has(x));
}

export async function supportSkill(pob, { inFile, outFile, skill = null, links = 5 }) {
  await pob.call("lua_load_build", { build_name: bn(inFile) });
  const setup = await pob.call("get_skill_setup", { main_only: false });
  const groups = [...setup.matchAll(/\*\*Group (\d+)[^*]*\*\*([\s\S]*?)(?=\*\*Group|$)/g)].map((m) => ({ i: Number(m[1]), body: m[2] }));
  const main = groups.find((g) => /MAIN/.test(g.body)) || groups[0];
  if (!main) throw new Error("no main socket group");
  const current = [...main.body.matchAll(/^\s+\d+\. (.+?) \(/gm)].map((m) => m[1]);
  const mainSkill = skill || current[0];
  // fresh greedy: keep only the main gem, then add links supports
  for (let i = current.length; i >= 2; i--) await pob.call("remove_gem", { group_index: main.i, gem_index: i });
  const chosen = [];
  const candidates = poolFor(skill).filter((c) => c !== mainSkill);
  const groupGems = async () => {
    const s = await pob.call("get_skill_setup", { main_only: false });
    const b = (s.split(`**Group ${main.i}`)[1] || "").split("**Group")[0];
    return [...b.matchAll(/^\s+\d+\. (.+?) \(/gm)].map((m) => m[1]);
  };
  const measure = async () => {
    const d = await dpsOf(pob, { skill });
    return d;
  };
  let best = await measure();
  console.log(`base ${mainSkill}: DPS ${(best.dps / 1e6).toFixed(3)}M (${best.isMinion ? "minion x" + best.multiplier : "player"})`);
  while (chosen.length < links) {
    let pick = null;
    for (const c of candidates) {
      if (chosen.includes(c)) continue;
      const add = await pob.call("add_gem", { group_index: main.i, gem_name: c, level: LVL[c] ?? 20, quality: LVL[c] ? 0 : 20 });
      if (/error|not found|unknown|cannot|invalid/i.test(add)) continue;
      const d = await measure();
      const gems = await groupGems();
      if (gems.length > chosen.length + 1) await pob.call("remove_gem", { group_index: main.i, gem_index: gems.length });
      if (!pick || d.dps > pick.d.dps) pick = { c, d };
    }
    if (!pick || pick.d.dps <= best.dps * 1.001) break;
    chosen.push(pick.c);
    await pob.call("add_gem", { group_index: main.i, gem_name: pick.c, level: LVL[pick.c] ?? 20, quality: LVL[pick.c] ? 0 : 20 });
    best = pick.d;
    console.log(`+ ${pick.c.padEnd(26)} DPS ${(best.dps / 1e6).toFixed(3)}M (${best.isMinion ? "minion x" + best.multiplier : "player"}) EHP ${Math.round(best.ehp)}`);
  }
  await pob.call("lua_save_build", { build_name: bn(outFile), overwrite: true });
  return { skill: mainSkill, supports: chosen, dps: best.dps, ehp: best.ehp, isMinion: best.isMinion, multiplier: best.multiplier };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [inF, outF, skillName] = process.argv.slice(2);
  const pob = await connect();
  const r = await supportSkill(pob, { inFile: inF, outFile: outF, skill: skillName });
  console.log(JSON.stringify(r, null, 1));
  pob.close();
  process.exit(0);
}
