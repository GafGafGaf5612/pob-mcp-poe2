/**
 * PoE2 boss data from the decoded client tables.
 *
 * A boss is a MonsterVarieties row referenced by WorldAreas.Bosses_*. HP is
 * derived, not invented:
 *
 *   hp = DefaultMonsterStats(areaLevel).life × LifeMultiplier / 100
 *
 * The base damage model is `Damage × DamageMultiplier / 100`; it is the normal
 * monster hit, not the boss's skill damage (which the client tables do not
 * carry). Area/map modifiers and pinnacle scaling are not applied here.
 */
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export interface Poe2Boss {
  name: string;
  varietyId: string;
  areaId: string;
  areaName: string;
  areaLevel: number;
  lifeMultiplier: number;
  damageMultiplier: number;
  baseLife: number;
  hp: number;
  baseDamage: number;
  damage: number;
}

interface BossCache {
  bosses: Poe2Boss[];
  byName: Map<string, Poe2Boss>;
}

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const normalize = (value: string) =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

let cache: BossCache | null = null;

async function loadBosses(): Promise<BossCache> {
  if (cache) return cache;

  const { loadTable } = await import(
    pathToFileURL(path.join(ROOT, "tools/poe2/client/decoded.mjs")).href
  );
  const { defaultMonsterStats } = await import(
    pathToFileURL(path.join(ROOT, "tools/poe2/data/monsters.mjs")).href
  );

  const areas: any[] = loadTable("WorldAreas");
  const varieties: any[] = loadTable("MonsterVarieties");
  const bosses: Poe2Boss[] = [];

  for (const area of areas) {
    const areaLevel = Number(area.AreaLevel ?? 0);
    if (areaLevel < 1) continue;
    const base = defaultMonsterStats(areaLevel);
    for (const index of area.Bosses_MonsterVarietiesKeys ?? []) {
      const variety = varieties[index];
      if (!variety?.Name) continue;
      const lifeMultiplier = Number(variety.LifeMultiplier ?? 100);
      const damageMultiplier = Number(variety.DamageMultiplier ?? 100);
      bosses.push({
        name: variety.Name,
        varietyId: variety.Id,
        areaId: area.Id,
        areaName: area.Name,
        areaLevel,
        lifeMultiplier,
        damageMultiplier,
        baseLife: base.life,
        hp: Math.round((base.life * lifeMultiplier) / 100),
        baseDamage: base.damage,
        damage: Number(((base.damage * damageMultiplier) / 100).toFixed(2)),
      });
    }
  }

  const byName = new Map<string, Poe2Boss>();
  for (const boss of bosses) {
    const key = normalize(boss.name);
    const previous = byName.get(key);
    if (!previous || boss.hp > previous.hp) byName.set(key, boss);
  }

  cache = { bosses, byName };
  return cache;
}

/** Exact boss name match (case/punctuation-insensitive); null when unknown. */
export async function findPoe2Boss(query: string): Promise<Poe2Boss | null> {
  const { byName } = await loadBosses();
  return byName.get(normalize(query)) ?? null;
}

/** Bosses sorted by derived HP, de-duplicated by name. */
export async function listPoe2Bosses(limit = 10): Promise<Poe2Boss[]> {
  const { bosses } = await loadBosses();
  const unique = new Map<string, Poe2Boss>();
  for (const boss of bosses) {
    const key = normalize(boss.name);
    const previous = unique.get(key);
    if (!previous || boss.hp > previous.hp) unique.set(key, boss);
  }
  return [...unique.values()].sort((a, b) => b.hp - a.hp).slice(0, limit);
}
