// One damage metric for every pipeline step (tree, supports, ascendancy, gear, report).
// Player skills: CombinedDPS. Minions: MinionCombinedDPS * ActiveMinionLimit. Totems/brands: CombinedDPS * entity limit.
// FullDPS is NOT used for ranking: it mixes Culling, impale and secondary groups. Components are stored for the report.
import { num } from "./gemlab.mjs";

const stat = (text, key) => {
  const m = text.match(new RegExp(`"${key}": (-?[\\d.e+]+)`));
  return m ? Number(m[1]) : 0;
};

export async function dpsOf(pob, { skill = null, category = "offense" } = {}) {
  const o = await pob.call("lua_get_stats", { category });
  const d = await pob.call("lua_get_stats", { category: "defense" });
  const f = [
    await pob.call("export_full_stats", { filter: "DPS" }),
    await pob.call("export_full_stats", { filter: "Minion" }),
    await pob.call("export_full_stats", { filter: "Totem" }),
    await pob.call("export_full_stats", { filter: "Brand" }),
    await pob.call("export_full_stats", { filter: "Life" }),
    await pob.call("export_full_stats", { filter: "Mana" }),
  ].join("\n");
  const g = (k) => stat(f, k);

  const combined = num(o, "CombinedDPS") || 0;
  const minion = num(o, "MinionCombinedDPS") || 0;
  const total = num(o, "TotalDPS") || 0;
  const culling = g("CullingDPS") || 0;
  const impale = g("ImpaleDPS") || 0;
  const dot = g("TotalDotDPS") || 0;
  const full = g("FullDPS") || 0;

  const minionLimit = Math.max(1, g("ActiveMinionLimit") || 1);
  const totemLimit = Math.max(1, g("ActiveTotemLimit") || 1);
  const brandLimit = Math.max(1, g("ActiveBrandLimit") || g("BrandLimit") || 1);

  const isMinion = !!(skill?.isMinion || minion > 0);
  const isTotem = !!(skill?.isTotem && totemLimit > 1);
  const isBrand = !!(skill?.isBrand && brandLimit > 1);
  const multiplier = isMinion ? minionLimit : isTotem ? totemLimit : isBrand ? brandLimit : 1;
  // Header DPS: Culling is a finisher, not a hit; keep it out of the ranked number (AGENTS 2026-11-22).
  const headerCombined = isMinion ? minion : Math.max(0, combined - culling);
  const base = headerCombined * multiplier;
  const combinedHeader = headerCombined * multiplier;

  const ehp = num(d, "TotalEHP") || 0;
  const life = num(d, "LifeUnreserved") || 0;
  const mana = num(d, "ManaUnreserved") || 0;
  const manaCost = num(o, "ManaCost") || 0;
  const lifeCost = num(o, "LifeCost") || 0;
  const manaPerSecond = num(o, "ManaPerSecondCost") || 0;
  const lifePerSecond = num(o, "LifePerSecondCost") || 0;
  const manaRegen = num(d, "ManaRegenRecovery") || g("ManaRegenRecovery");
  const lifeRegen = num(d, "LifeRegenRecovery") || g("LifeRegenRecovery");
  const manaLeech = g("ManaLeechGainRate");
  const lifeLeech = g("LifeLeechGainRate");

  const manaSus = manaPerSecond > 0 ? (manaRegen + manaLeech) / manaPerSecond : 1;
  const lifeSus = lifePerSecond > 0 ? (lifeRegen + lifeLeech) / lifePerSecond : 1;
  const playerSus = Math.max(0, Math.min(1, manaSus, lifeSus));
  // Minions, totems and brands keep dealing damage after one cast; continuous-cast sustain does not apply.
  const sus = isMinion || isTotem || isBrand ? 1 : playerSus;
  const costOk = manaCost <= mana + 1e-9 && lifeCost <= life + 1e-9;
  const sustainOk = manaPerSecond <= manaRegen + manaLeech + 1e-9 && lifePerSecond <= lifeRegen + lifeLeech + 1e-9;
  const payableOk = manaCost <= mana + 1e-9 || manaPerSecond === 0;

  return {
    dps: payableOk ? base * sus : 0,
    rawDps: base,
    headerDps: combinedHeader,
    combined,
    minion,
    total,
    culling,
    impale,
    dot,
    full,
    multiplier,
    isMinion,
    isTotem,
    isBrand,
    minionLimit,
    totemLimit,
    brandLimit,
    ehp,
    life,
    mana,
    manaCost,
    lifeCost,
    manaPerSecond,
    lifePerSecond,
    manaRegen,
    lifeRegen,
    manaLeech,
    lifeLeech,
    sus,
    playerSus,
    costOk,
    sustainOk,
    payableOk,
  };
}

// Parse a lua_simulate diff: "Combined DPS: 1,234 → 5,678" / "Minion Combined DPS: ...".
export function simDps(text, { minion = false } = {}) {
  const key = minion ? "Minion Combined DPS" : "Combined DPS";
  const re = new RegExp(`${key}: ([\\d,.]+) → ([\\d,.]+)`);
  const m = text.match(re);
  if (!m) return null;
  const n = (s) => Number(s.replace(/,/g, ""));
  return { before: n(m[1]), after: n(m[2]), ratio: n(m[2]) / Math.max(n(m[1]), 1e-9) };
}

// Apply an explicit enemy config: PoB's default is Pinnacle and switching to None does not reset resistances.
export async function setEnemyConfig(pob, { boss = false, level = 83, damage = null } = {}) {
  const cfg = {
    enemyIsBoss: boss ? "Boss" : "None",
    enemyLevel: level,
    enemyFireResist: boss ? 40 : 0,
    enemyColdResist: boss ? 40 : 0,
    enemyLightningResist: boss ? 40 : 0,
    enemyChaosResist: boss ? 25 : 0,
  };
  if (damage) Object.assign(cfg, damage);
  for (const [k, v] of Object.entries(cfg)) await pob.call("set_config", { config_name: k, value: v });
  return cfg;
}
