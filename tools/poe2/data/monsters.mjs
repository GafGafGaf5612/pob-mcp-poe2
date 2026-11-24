// Read-only monster data over the decoded client tables.
//
//   import { defaultMonsterStats, monsterVariety, worldArea } from "../tools/poe2/data/monsters.mjs";
//
// Every join follows the schema: MonsterVarieties.MonsterType is a row index
// into MonsterTypes, MonsterTypes.MonsterResistances is an array of row
// indices into MonsterResistances, WorldAreas.Bosses_* are row indices into
// MonsterVarieties. Resistance profiles keep all five tier arrays; which tier
// applies at a given area level is not modelled here.
import { loadTable } from "../client/decoded.mjs";

let cache;

function tables() {
  if (cache) return cache;
  const varietyRows = loadTable("MonsterVarieties");
  const typeRows = loadTable("MonsterTypes");
  const profileRows = loadTable("MonsterResistances");
  const areaRows = loadTable("WorldAreas");
  const statsRows = loadTable("Stats");
  cache = {
    defaultStats: new Map(loadTable("DefaultMonsterStats").map((row) => [Number(row.DisplayLevel), row])),
    mapDifficulty: new Map(loadTable("MonsterMapDifficulty").map((row) => [row.MapLevel, row])),
    bossDifficulty: new Map(loadTable("MonsterMapBossDifficulty").map((row) => [row.MapLevel, row])),
    varietiesById: new Map(varietyRows.map((row) => [row.Id, row])),
    typesByIndex: new Map(typeRows.map((row) => [row._index, row])),
    profilesByIndex: new Map(profileRows.map((row) => [row._index, row])),
    areasById: new Map(areaRows.map((row) => [row.Id, row])),
    statIds: new Map(statsRows.map((row) => [row._index, row.Id])),
  };
  return cache;
}

function requireRow(map, key, table, range) {
  const row = map.get(key);
  if (!row) throw new Error(`${table} has no row for ${range ? `${range} ` : ""}${key}`);
  return row;
}

export function defaultMonsterStats(level) {
  const row = requireRow(tables().defaultStats, level, "DefaultMonsterStats", "level");
  return {
    level,
    damage: row.Damage,
    evasion: row.Evasion,
    accuracy: row.Accuracy,
    life: row.MonsterLife,
    experience: row.Experience,
    allyLife: row.AllyLife,
    armour: row.Armour,
    difficulty: row.Difficulty,
    minionDamage: row.MinionDamage,
    evasiveEvasion: row.EvasiveEvasion,
    ailmentThreshold: row.AilmentThreshold,
    poiseThreshold: row.PoiseThreshold,
    altLife2: row.AltLife2,
    leechResistance: row.LeechResistance,
    moreElementalDamage: row.MoreElementalDamage,
    moreChaosDamage: row.MoreChaosDamage,
    rareUniqueLeechResistance: row.RareUniqueLeechResistance,
    uniqueMonsterDamageTakenFromMinions: row.UniqueMonsterDamageTakenFromMinions,
    moreDamageAgainstNonUnique: row.MoreDamageAgainstNonUnique,
  };
}

function difficultyRow(map, mapLevel, table) {
  const row = requireRow(map, mapLevel, table, "map level");
  const stats = [];
  for (let slot = 1; slot <= 5; slot++) {
    const index = row[`StatsKey${slot}`];
    if (index === null || index === undefined) continue;
    const stat = tables().statIds.get(index);
    if (!stat) throw new Error(`${table} row ${mapLevel} references missing Stats row ${index}`);
    stats.push({ stat, value: row[`Stat${slot}Value`], index });
  }
  return { mapLevel, stats };
}

export function mapDifficulty(mapLevel) {
  return difficultyRow(tables().mapDifficulty, mapLevel, "MonsterMapDifficulty");
}

export function bossDifficulty(mapLevel) {
  return difficultyRow(tables().bossDifficulty, mapLevel, "MonsterMapBossDifficulty");
}

function resistanceProfile(index, varietyId) {
  const row = tables().typesByIndex.get(index);
  if (!row) throw new Error(`MonsterVarieties ${varietyId} references missing MonsterTypes row ${index}`);
  return row;
}

function profilesFor(type) {
  return type.MonsterResistances.map((index) => {
    const row = tables().profilesByIndex.get(index);
    if (!row) throw new Error(`MonsterTypes ${type.Id} references missing MonsterResistances row ${index}`);
    return {
      id: row.Id,
      fire: [row.Fire1, row.Fire2, row.Fire3, row.Fire4, row.Fire5],
      cold: [row.Cold1, row.Cold2, row.Cold3, row.Cold4, row.Cold5],
      lightning: [row.Lightning1, row.Lightning2, row.Lightning3, row.Lightning4, row.Lightning5],
      chaos: [row.Chaos1, row.Chaos2, row.Chaos3, row.Chaos4, row.Chaos5],
    };
  });
}

export function monsterVariety(id) {
  const row = tables().varietiesById.get(id);
  if (!row) throw new Error(`MonsterVarieties has no row for ${id}`);
  const type =
    row.MonsterType === null || row.MonsterType === undefined
      ? null
      : (() => {
          const typeRow = resistanceProfile(row.MonsterType, id);
          return {
            id: typeRow.Id,
            isSummoned: typeRow.IsSummoned,
            armour: typeRow.Armour,
            evasion: typeRow.Evasion,
            energyShieldFromLife: typeRow.EnergyShieldFromLife,
            damageSpread: typeRow.DamageSpread,
            resistanceProfiles: profilesFor(typeRow),
          };
        })();
  return {
    id: row.Id,
    name: row.Name,
    monsterType: type,
    movementSpeed: row.MovementSpeed,
    objectSize: row.ObjectSize,
    minimumAttackDistance: row.MinimumAttackDistance,
    maximumAttackDistance: row.MaximumAttackDistance,
    modelSizeMultiplier: row.ModelSizeMultiplier,
    experienceMultiplier: row.ExperienceMultiplier,
    minAgroRange: row.MinAgroRange,
    maxAgroRange: row.MaxAgroRange,
    bloodType: row.BloodType,
    monsterCategory: row.MonsterCategory,
    monsterArmour: row.MonsterArmour,
    poiseThreshold: row.PoiseThreshold,
    attackCrit: row.AttackCrit,
    damageMultiplier: row.DamageMultiplier,
    lifeMultiplier: row.LifeMultiplier,
    attackSpeed: row.AttackSpeed,
  };
}

export function monster(id) {
  return monsterVariety(id);
}

export function worldArea(id) {
  const row = tables().areasById.get(id);
  if (!row) throw new Error(`WorldAreas has no row for ${id}`);
  return {
    id: row.Id,
    name: row.Name,
    act: row.Act,
    areaLevel: row.AreaLevel,
    isTown: row.IsTown,
    hasWaypoint: row.HasWaypoint,
    isMapArea: row.IsMapArea,
    isUniqueMapArea: row.IsUniqueMapArea,
    maxLevel: row.MaxLevel,
    bossIndices: [...(row.Bosses_MonsterVarietiesKeys ?? [])],
    monsterIndices: [...(row.Monsters_MonsterVarietiesKeys ?? [])],
  };
}

function resolveAreaMonsters(areaId, indices) {
  const rows = loadTable("MonsterVarieties");
  return indices.map((index) => {
    const row = rows[index];
    if (!row) throw new Error(`WorldAreas ${areaId} references missing MonsterVarieties row ${index}`);
    return { id: row.Id, name: row.Name };
  });
}

export function areaMonsters(id) {
  const area = worldArea(id);
  return {
    area,
    bosses: resolveAreaMonsters(id, area.bossIndices),
    monsters: resolveAreaMonsters(id, area.monsterIndices),
  };
}
