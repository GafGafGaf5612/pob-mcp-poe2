// Pick the damage/clear group in builds whose skill groups have no labels.
// User-exported PoB files often have label="" on every group; the old fallback
// picked the main skill, which silently replaced clear with single-target.
const NON_DAMAGE = /^(Determination|Grace|Discipline|Haste|Hatred|Wrath|Anger|Herald|Enfeeble|Conductivity|Vulnerability|Despair|Flammability|Frostbite|Assassin|Poacher|Leap Slam|Frostblink|Flame Dash|Dash|Shield Charge|Molten Shell|Steelskin|Immortal|Arcane Cloak|Blood Rage|Phase Run|Summon|Portal|Convocation|Cast when|Increased Duration|Faster Attacks|Momentum|Inspiration|Empower|Enhance|Enlighten)/i;
const DAMAGE = /Spark|Tendrils|Arc|Brand|Orb of Storms|Nova|Barrage|Tornado|Lightning Arrow|Kinetic|Storm|Fireball|Ice|Cleave|Sweep|Cyclone|Blade|Reave|Lacerate|Spectral|Volley|Rain|Shot|Arrow|Projectile|Lance|Blast|Bolt|Strike|Wave|Beam|Conduit|Fusillade|Blast|Mine|Trap/i;

export function pickClearGroup(groups, mainIdx) {
  const labelled = groups.find((g) => /^Clear/i.test(g.label || ""));
  if (labelled) return labelled;
  const main = groups.find((g) => g.i === Number(mainIdx));
  const pool = groups.filter((g) => g.i !== Number(mainIdx));
  const damage = pool.find((g) => g.gems?.[0] && DAMAGE.test(g.gems[0]) && !NON_DAMAGE.test(g.gems[0]));
  if (damage) return damage;
  const helmet = pool.find((g) => g.slot === "Helmet" && g.gems?.length);
  return helmet || main || groups[0];
}

export function pickMoveGroup(groups) {
  return groups.find((g) => /^Move/i.test(g.label || ""))
    || groups.find((g) => (g.gems || []).some((n) => /^(Leap Slam|Shield Charge|Dash|Frostblink|Flame Dash)$/.test(n)))
    || null;
}
