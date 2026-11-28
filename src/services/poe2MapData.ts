import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

// The unit tests run under ts-jest's CommonJS transform, where `import.meta`
// and native `import()` of the repo's .mjs adapters are unavailable. Read the
// same decoded client snapshot directly. The MCP server is started from the
// repository root by run-pob-mcp.mjs; POB_MCP_ROOT lets other launchers pin it.
const ROOT = process.env.POB_MCP_ROOT ?? process.cwd();
const DATA_DIR = path.join(ROOT, "tools/data/poe2-client/json");

const FILE_BY_TABLE: Record<string, string> = {
  DefaultMonsterStats: "defaultmonsterstats.json.gz",
  MonsterMapDifficulty: "monstermapdifficulty.json.gz",
  MonsterMapBossDifficulty: "monstermapbossdifficulty.json.gz",
  Stats: "stats.json.gz",
  WorldAreas: "worldareas.json.gz",
  MonsterVarieties: "monstervarieties.json.gz",
};

type Row = Record<string, unknown>;

const tableCache = new Map<string, Row[]>();

function loadTable(table: string): Row[] {
  const cached = tableCache.get(table);
  if (cached) return cached;
  const file = FILE_BY_TABLE[table];
  if (!file) throw new Error(`unsupported client table ${table}`);
  const full = path.join(DATA_DIR, file);
  const rows = JSON.parse(zlib.gunzipSync(fs.readFileSync(full)).toString("utf8")) as Row[];
  tableCache.set(table, rows);
  return rows;
}

export interface MapModProfile {
  fecundLifePct: number;
  savageDamagePct: number;
  resistantElementalPct: number;
  resistantChaosPct: number;
  titansBossLifePct: number;
  burningPhysAsFirePct: number;
  bufferedEsPct: number;
}

export const MAP_MOD_PROFILE: MapModProfile = {
  fecundLifePct: 45,
  savageDamagePct: 24,
  resistantElementalPct: 40,
  resistantChaosPct: 25,
  titansBossLifePct: 35,
  burningPhysAsFirePct: 100,
  bufferedEsPct: 45,
};

export interface MapProfile {
  level: number;
  monsterLife: number;
  monsterDamage: number;
  monsterHit: number;
  monsterElementalResist: number;
  monsterChaosResist: number;
  bossLife: number;
  bossHit: number;
  monsterLifeMultiplier: number;
  bossLifeMultiplier: number;
  monsterDamageMultiplier: number;
  packCount: number;
  packSize: number;
  rareCount: number;
  pathLengthUnits: number;
  baseMoveSpeedMps: number;
}

export interface TargetBoss {
  name: string;
  level: number;
  hp: number;
  damage: number;
  fireResist: number;
  coldResist: number;
  lightningResist: number;
  chaosResist: number;
  resistanceSource: "pob2-default" | "override";
}

const round2 = (value: number): number => Math.round(value * 100) / 100;

let statNames: Map<number, string> | null = null;

function statsTable(): Map<number, string> {
  if (statNames) return statNames;
  statNames = new Map(
    loadTable("Stats").map((row) => [Number(row._index), String(row.Id ?? "")]),
  );
  return statNames;
}

function defaultMonsterStats(level: number): Row {
  const row = loadTable("DefaultMonsterStats").find(
    (entry) => Number(entry.DisplayLevel) === level,
  );
  if (!row) throw new Error(`DefaultMonsterStats has no row for level ${level}`);
  return row;
}

function difficultyStats(table: string, mapLevel: number): Array<{ stat: string; value: number }> {
  const row = loadTable(table).find((entry) => Number(entry.MapLevel) === mapLevel);
  if (!row) throw new Error(`${table} has no row for map level ${mapLevel}`);
  const names = statsTable();
  const stats: Array<{ stat: string; value: number }> = [];
  for (let slot = 1; slot <= 5; slot += 1) {
    const key = row[`StatsKey${slot}`];
    if (key === null || key === undefined) continue;
    const stat = names.get(Number(key));
    if (!stat) throw new Error(`${table} references missing Stats row ${key}`);
    stats.push({ stat, value: Number(row[`Stat${slot}Value`] ?? 0) });
  }
  return stats;
}

function difficultyMultiplier(
  stats: Array<{ stat: string; value: number }>,
  stat: string,
): number {
  const entry = stats.find((item) => item.stat === stat);
  return entry ? 1 + entry.value / 100 : 1;
}

export function getMapProfile(input: {
  tier: number;
  mods: MapModProfile;
}): MapProfile {
  const level = 64 + input.tier;
  const base = defaultMonsterStats(level);
  const mapDifficulty = difficultyStats("MonsterMapDifficulty", level);
  const bossDifficulty = difficultyStats("MonsterMapBossDifficulty", level);

  const lifeMult = difficultyMultiplier(mapDifficulty, "map_hidden_monster_life_+%_final");
  const damageMult = difficultyMultiplier(mapDifficulty, "map_hidden_monster_damage_+%_final");
  const bossLifeMult = difficultyMultiplier(bossDifficulty, "map_hidden_monster_life_+%_final");
  const bossDamageMult = difficultyMultiplier(bossDifficulty, "map_hidden_monster_damage_+%_final");

  const monsterLife = Number(base.MonsterLife) * lifeMult;
  const monsterDamage = round2(Number(base.Damage) * damageMult);
  const monsterHit = round2((monsterDamage * 1.5) / 4.4);
  const bossLife = Math.round(monsterLife * 2.5 * bossLifeMult);
  const bossHit = round2((monsterDamage * 1.5 * 4 * bossDamageMult) / 4.4);

  const fecund = 1 + input.mods.fecundLifePct / 100;
  const buffered = 1 + input.mods.bufferedEsPct / 100;
  const titans = 1 + input.mods.titansBossLifePct / 100;
  const monsterLifeMultiplier = fecund * buffered;

  return {
    level,
    monsterLife,
    monsterDamage,
    monsterHit,
    monsterElementalResist: input.mods.resistantElementalPct,
    monsterChaosResist: input.mods.resistantChaosPct,
    bossLife,
    bossHit,
    monsterLifeMultiplier,
    bossLifeMultiplier: monsterLifeMultiplier * titans,
    monsterDamageMultiplier: 1 + input.mods.savageDamagePct / 100,
    packCount: 12,
    packSize: 8,
    rareCount: 3,
    pathLengthUnits: 1600,
    baseMoveSpeedMps: 3.7,
  };
}

const PINNACLE_AREA = /^(MapUberBoss_|BreachDomain_|Abyss_Pinnacle$|.*LeagueBoss$|Sanctum_4$|G3_10$)/;
const QUEST_AREA = /_Quest$/;
const CAMPAIGN_LEVEL = 65;

interface PinnacleEncounter {
  name: string;
  areaId: string;
  level: number;
  hp: number;
  baseHit: number;
  campaign: boolean;
}

const normalize = (value: string): string =>
  value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

let encountersCache: PinnacleEncounter[] | null = null;

function pinnacleEncounters(): PinnacleEncounter[] {
  if (encountersCache) return encountersCache;
  const areas = loadTable("WorldAreas");
  const varieties = loadTable("MonsterVarieties");
  const encounters = new Map<string, PinnacleEncounter>();

  for (const area of areas) {
    const areaId = String(area.Id ?? "");
    if (!PINNACLE_AREA.test(areaId) || QUEST_AREA.test(areaId)) continue;
    const level = Number(area.AreaLevel ?? 0);
    if (level < 1) continue;
    const baseLife = Number(defaultMonsterStats(level).MonsterLife);
    const baseDamage = Number(defaultMonsterStats(level).Damage);
    for (const index of (area.Bosses_MonsterVarietiesKeys as number[] | undefined) ?? []) {
      const variety = varieties[index];
      if (!variety?.Name) continue;
      const lifeMultiplier = Number(variety.LifeMultiplier ?? 100);
      const damageMultiplier = Number(variety.DamageMultiplier ?? 100);
      const encounter: PinnacleEncounter = {
        name: String(variety.Name),
        areaId,
        level,
        hp: Math.round((baseLife * lifeMultiplier) / 100),
        baseHit: round2((baseDamage * damageMultiplier) / 100),
        campaign: level < CAMPAIGN_LEVEL,
      };
      const key = `${encounter.name}|${areaId}`;
      const previous = encounters.get(key);
      if (!previous || encounter.hp > previous.hp) encounters.set(key, encounter);
    }
  }
  encountersCache = [...encounters.values()];
  return encountersCache;
}

export function getTargetBoss(
  query: string,
  resistances?: { fire: number; cold: number; lightning: number; chaos: number },
): TargetBoss {
  const key = normalize(query);
  const matches = pinnacleEncounters().filter((encounter) => normalize(encounter.name) === key);
  if (matches.length === 0) throw new Error(`No pinnacle encounter named "${query}".`);
  const encounter = matches.sort((a, b) => b.hp - a.hp)[0];
  if (encounter.campaign) {
    throw new Error(
      `${encounter.name} is a campaign-level encounter; use a pinnacle encounter.`,
    );
  }
  return {
    name: encounter.name,
    level: encounter.level,
    hp: encounter.hp,
    damage: encounter.baseHit,
    fireResist: resistances?.fire ?? 50,
    coldResist: resistances?.cold ?? 50,
    lightningResist: resistances?.lightning ?? 50,
    chaosResist: resistances?.chaos ?? 0,
    resistanceSource: resistances ? "override" : "pob2-default",
  };
}
