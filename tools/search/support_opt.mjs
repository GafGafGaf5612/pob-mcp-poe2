// Main-skill support re-optimisation on the current build: drop listed aura groups, then greedy 5 supports for
// Kinetic Bolt, rejecting any setup whose cost cannot be paid from unreserved mana (ManaCostPayablePool < 0).
//   node support_opt.mjs <in.xml> <out.xml> [dropGroupLabel,...]   (env BODY=<item text file> puts that body armour on first)
import { lab, num } from "../lib/gemlab.mjs";
import { bn } from "../lib/paths.mjs";
const [inF, outF, drop = ""] = process.argv.slice(2);
const CANDS = ["Cluster Traps", "Trap and Mine Damage", "Swift Assembly", "Charged Mines", "Minefield", "High-Impact Mine", "Trap", "Blastchain Mine", "Advanced Traps", "Controlled Destruction", "Hypothermia", "Cold Penetration", "Elemental Focus", "Spell Echo", "Unleash", "Spell Cascade", "Concentrated Effect", "Increased Area of Effect", "Efficacy", "Empower", "Multistrike", "Melee Physical Damage", "Brutality", "Fist of War", "Ancestral Call", "Pulverise", "Shockwave", "Ruthless", "Rage", "Damage on Full Life", "Infused Channelling", "Swift Affliction", "Deadly Ailments", "Unbound Ailments", "Burning Damage", "Immolate", "Combustion", "Arcane Surge", "Archmage", "Bonechill", "Minion Damage", "Melee Splash", "Lightning Penetration", "Fire Penetration", "Critical Strike Affliction", "Pinpoint", "Intensify", "Focused Ballista", "Behead", "Cruelty", "Close Combat", "Overcharge", "Infernal Legion", "Feeding Frenzy", "Predator", "Elemental Army", "Inspiration", "Added Chaos Damage", "Withering Touch", "Void Manipulation", "Volley", "Fork", "Chain", "Pierce", "Returning Projectiles", "Lifetap", "Unleash", "Vicious Projectiles", "Elemental Damage with Attacks", "Increased Critical Strikes", "Increased Critical Damage", "Barrage Support",
  "Greater Multiple Projectiles", "Lesser Multiple Projectiles", "Slower Projectiles", "Added Lightning Damage", "Added Cold Damage", "Added Fire Damage",
  "Physical to Lightning", "Elemental Focus", "Lightning Penetration", "Cold Penetration", "Fire Penetration", "Impale", "Brutality", "Faster Attacks",
  "Inspiration", "Power Charge On Critical", "Culling Strike", "Void Manipulation", "Prismatic Burst", "Close Combat", "Hypothermia", "Ice Bite",
  "Mark On Hit", "Damage on Full Life", "Trinity"];
const NO = ["Damage on Full Life", "Elemental Army", "Predator", ...(process.env.EXCLUDE || "").split(",").filter(Boolean)];
// gems whose real maximum level is not 20 (PoB would extrapolate): use the highest obtainable level
const LVL = { Empower: 3, Enhance: 3, Enlighten: 3 }; // conditional (needs full life): excluded under the honest config
// Withering Touch: 25% chance on hit, 2 s duration, ~20 hits/s (3.9 attacks x 5 Barrage projectiles) -> ~10 stacks (cap 15)
const WB = Number(process.env.WITHER_BASE || 0);
const G = Number(process.env.GROUP || 1); // main socket group index // stacks the build already keeps without the support (e.g. Unholy Might from Sin's Rebirth)
const GRANTS = { "Power Charge On Critical": [["usePowerCharges", true]], "Withering Touch": [["multiplierWitheredStackCount", Math.min(15, WB + 10)]], Rage: [["multiplierRage", Number(process.env.RAGE || 40)]] };
const L = await lab();
await L.pob.call("lua_load_build", { build_name: bn(inF) });
for (const lab_ of drop.split(",").filter(Boolean)) {
  const s = await L.pob.call("get_skill_setup", { main_only: false });
  const g = [...s.matchAll(/\*\*Group (\d+)[^*]*\*\*\s*\n\s*Label: ([^\n]+)/g)].find((m) => m[2].trim() === lab_);
  if (g) { await L.pob.call("remove_skill", { group_index: Number(g[1]) }); console.log("dropped", lab_); }
}
if (process.env.BODY) await L.pob.call("add_item", { item_text: (await import("node:fs")).readFileSync(process.env.BODY, "utf8"), slot_name: "Body Armour" });
await L.pob.call("set_main_skill", { group_index: G });
async function m(chosen) {
  const cfg = { usePowerCharges: !!process.env.KEEP_POWER, multiplierWitheredStackCount: WB, multiplierRage: 0 };
  for (const c of chosen) for (const [k, v] of GRANTS[c] || []) cfg[k] = v;
  for (const [k, v] of Object.entries(cfg)) await L.pob.call("set_config", { config_name: k, value: v });
  const a = await L.pob.call("lua_get_stats", { category: "all" });
  const d = await L.pob.call("lua_get_stats", { category: "defense" });
  const f = (await L.pob.call("export_full_stats", { filter: "Mana" })) + (await L.pob.call("export_full_stats", { filter: "Life" })) + (await L.pob.call("export_full_stats", { filter: "ActiveTotemLimit" })) + (await L.pob.call("export_full_stats", { filter: "CullingDPS" }));
  const g = (k) => Number((f.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
  // sustained factor: share of casts the resources pay for when casting non-stop (PoB does not check this)
  const mc = g("ManaPerSecondCost"), lc = g("LifePerSecondCost");
  const sus = Math.min(1, mc > 0 ? (g("ManaRegenRecovery") + g("ManaLeechGainRate")) / mc : 1, lc > 0 ? (g("LifeRegenRecovery") + g("LifeLeechGainRate")) / lc : 1);
  const tot = process.env.TOTEM ? Math.max(1, g("ActiveTotemLimit")) : 1; // PoB shows one totem; every totem hits the boss
  const raw = (num(a, "CombinedDPS") - (process.env.REAL ? g("CullingDPS") : 0)) * tot; // REAL=1: without the Culling Strike equivalent
  return { dps: process.env.SUSTAIN ? raw * sus : raw, raw, sus, ehp: num(d, "TotalEHP"), pool: g("ManaCostPayablePool"), cost: g("ManaCost") };
}
const SKILL = process.env.SKILL || "Kinetic Bolt";
const BASE = (process.env.BASEGEMS || "").split(",").filter(Boolean); // gems that must stay linked, e.g. Spell Totem
await L.setGroup(G, [SKILL, ...BASE]);
const chosen = [...BASE];
for (let slot = BASE.length; slot < 5; slot++) {
  let best = null;
  for (const c of CANDS.filter((c) => !chosen.includes(c) && !NO.includes(c))) {
    const a = await L.pob.call("add_gem", { group_index: G, gem_name: c, level: LVL[c] ?? 20, quality: LVL[c] ? 0 : 20 });
    if (/error|not found|unknown|cannot/i.test(a)) continue;
    const s = await m([...chosen, c]);
    const gems = await L.groupGems(G);
    if (gems.length > chosen.length + 1) await L.pob.call("remove_gem", { group_index: G, gem_index: gems.length });
    if (slot === 4 && !(s.pool >= s.cost)) continue; // the finished link must be payable: unreserved mana >= cost per use
    if (!best || s.dps > best.dps) best = { c, ...s };
  }
  chosen.push(best.c);
  await L.pob.call("add_gem", { group_index: G, gem_name: best.c, level: LVL[best.c] ?? 20, quality: LVL[best.c] ? 0 : 20 });
  console.log(`+ ${best.c.padEnd(28)} DPS ${(best.dps / 1e6).toFixed(3)}M (raw ${(best.raw / 1e6).toFixed(3)}M, sustain ${(best.sus * 100).toFixed(0)}%) cost ${best.cost} pool ${best.pool}`);
}
const fin = await m(chosen);
console.log(`final: ${chosen.join(", ")} | DPS ${(fin.dps / 1e6).toFixed(3)}M (raw ${(fin.raw / 1e6).toFixed(3)}M, sustain ${(fin.sus * 100).toFixed(0)}%) EHP ${Math.round(fin.ehp)} cost ${fin.cost} pool ${fin.pool}`);
console.log(await L.pob.call("lua_save_build", { build_name: bn(outF), overwrite: true }));
L.pob.close(); process.exit(0);
