#!/usr/bin/env node
/*
 * client_probe.mjs — read the decompiled Path of Exile 3.30 client tables when PoB
 * and the shared `tools/data/` snapshots cannot answer a mechanics question.
 *
 * This is an EXTREME-CASE tool. The first source is always PoB (`lua_get_stats`,
 * `lua_simulate`, the PoB source itself). The client tables are used for things PoB
 * does not model: monster ailment thresholds, boss minimum action speed mods,
 * freeze/pin action-speed caps, and raw mod keys.
 *
 * Commands:
 *   node tools/client/client_probe.mjs check [--strict] [--json]
 *   node tools/client/client_probe.mjs monster "The Shaper" [--json]
 *   node tools/client/client_probe.mjs freeze "The Shaper" [--level 84] [--hit 1000000]
 *   node tools/client/client_probe.mjs freeze "Talin, Faithbreaker" --hp 86161158 --level 83
 *   node tools/client/client_probe.mjs pin [--skill "Bear Trap"] [--json]
 *   node tools/client/client_probe.mjs mod 4713 [--json]
 *   node tools/client/client_probe.mjs stat 12600
 *   node tools/client/client_probe.mjs buff frozen
 *
 * Data:
 *   --client <dir>   MonsterVarieties / DefaultMonsterStats / MonsterMapBossDifficulty /
 *                    MonsterMapDifficulty / MonsterTypes / WorldAreas .datc64
 *                    (default: builds/2026-11-22_pinnacle-boss-db/client)
 *   --json-dir <dir> ActiveSkills / GrantedEffects / GrantedEffectStatSets /
 *                    GrantedEffectsPerLevel / Stats .json (default: client-data/3_30)
 *   --mods <file>    Mods.datc64 (optional; exact version required, see check)
 *   --buffdefs <file> BuffDefinitions.datc64 (optional; exact version required)
 *
 * Evidence and limitations: tools/client/README.md.
 */
import fs from "node:fs";
import path from "node:path";
import { ROOT } from "../lib/paths.mjs";

const MARKER = Buffer.from([0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb, 0xbb]);
const PINNACLE = path.join(ROOT, "builds", "2026-11-22_pinnacle-boss-db", "data", "pinnacle.json");
const DEFAULT_CLIENT = path.join(ROOT, "builds", "2026-11-22_pinnacle-boss-db", "client");
const DEFAULT_JSON = path.join(ROOT, "client-data", "3_30");

// Client stat ids used by the freeze/pin checks (3.30.0d Stats.json).
const STAT = {
  isFrozen: 1843,
  freezeActionSpeed: 12600,
  baseFreezeChance: 457,
  freezeDuration: 203,
  freezeAsThough: 2114,
  critsDoNotAlwaysFreeze: 4730,
  noMovementSpeed: 7038,
  rainOfArrowsPin: 2235,
  mapAvoidFreezeChill: 3307,
  mapRandomAilmentImmunity: 1229,
  hoarfrost: 20804,
  minActionSpeed: 19006,
  cannotReduceActionSpeed: 3446,
};

// Mod keys that change the freeze outcome. The names are validated against Mods.datc64
// in `check`; the 50% value is the game-table tooltip, not a PoB value.
const KNOWN_MODS = new Map([
  [4156, { id: "MonsterMapBoss", effect: "map boss marker" }],
  [4713, { id: "CannotBeSlowedBelowValueBosses", effect: "action speed cannot go below 50% of base (freeze is only a 50% slow)" }],
  [13467, { id: "MonsterCannotBeSlowed", effect: "action speed cannot go below base; freeze gives no slowdown" }],
  [23707, { id: "StunRepeatImmunityMapBossSuper", effect: "stun repeat immunity (not freeze)" }],
  [32574, { id: "PinnacleAtlasBoss", effect: "pinnacle boss marker" }],
]);

const args = process.argv.slice(2);
const { opts, pos } = parseArgs(args);
const cmd = pos[0] && !pos[0].startsWith("-") ? pos[0] : "help";
const rest = pos.slice(cmd === "help" ? 0 : 1);
function parseArgs(argv) {
  const out = {};
  const positional = [];
  const FLAGS = new Set(["json", "strict", "help", "first", "boss", "normal", "map", "no-map"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      if (FLAGS.has(key)) out[key] = true;
      else if (argv[i + 1] && !argv[i + 1].startsWith("--")) out[key] = argv[++i];
      else out[key] = true;
    } else positional.push(a);
  }
  return { opts: out, pos: positional };
}
const opt = (name, fallback = null) => opts[name] ?? fallback;
const flag = (name) => opts[name] === true;
const nf = new Intl.NumberFormat("en-US");
const fmt = (v) => v == null ? "—" : nf.format(Math.round(v));
const norm = (s) => String(s).toLowerCase().replace(/[_()[\],]/g, " ").replace(/\s+/g, " ").trim();

const CLIENT = path.resolve(String(opt("client", process.env.POB_CLIENT_330 || DEFAULT_CLIENT)));
const JSON_DIR = path.resolve(String(opt("json-dir", process.env.POB_CLIENT_JSON || DEFAULT_JSON)));

function readJson(name) {
  return JSON.parse(fs.readFileSync(path.join(JSON_DIR, name), "utf8"));
}
function maybeJson(name) {
  try { return readJson(name); } catch { return null; }
}
function exists(file) { return file && fs.existsSync(file); }
function isUnder(file, dir) {
  if (!file) return false;
  const rel = path.relative(dir, path.resolve(file));
  return !!rel && !rel.startsWith("..") && !path.isAbsolute(rel);
}

function findOptionalFile(kind) {
  const envName = kind === "mods" ? "POB_MODS_DAT" : kind === "buffdefs" ? "POB_BUFFDEFS_DAT" : "POB_TAGS_DAT";
  const explicit = opt(kind, process.env[envName]);
  if (explicit) return path.resolve(String(explicit));
  const names = kind === "mods" ? ["Mods.datc64", "mods.datc64"]
    : kind === "buffdefs" ? ["BuffDefinitions.datc64", "buffdefinitions.datc64"]
      : ["Tags.datc64", "tags.datc64"];
  const local = names.map((n) => path.join(CLIENT, n)).find(exists);
  if (local) return local;
  // Known local unpackings on this machine, only as a fallback. check() validates them.
  const fallback = kind === "mods"
    ? ["E:/Cargo/target/new-client-3.30/dat/new/Mods.datc64", "E:/LocalExile/assets/data/mods.datc64"]
    : kind === "buffdefs"
      ? ["E:/LocalExile/assets/data/buffdefinitions.datc64", "E:/poeoffline/out/data2/BuffDefinitions.datc64"]
      : ["E:/poeoffline/out/data/Tags.datc64", "E:/LocalExile/assets/data/tags.datc64"];
  return fallback.find(exists) || null;
}
const MODS_FILE = findOptionalFile("mods");
const BUFFS_FILE = findOptionalFile("buffdefs");
const TAGS_FILE = findOptionalFile("tags");

// ---------- .datc64 reader ----------
function loadDat(file) {
  if (!exists(file)) throw new Error(`file not found: ${file}`);
  const buf = fs.readFileSync(file);
  if (buf.length < 8) throw new Error(`${file}: too small`);
  const rowCount = buf.readUInt32LE(0);
  let dataOffset = buf.indexOf(MARKER, 4);
  if (dataOffset < 0) dataOffset = buf.length;
  const rowSize = (dataOffset - 4) / rowCount;
  if (!Number.isInteger(rowSize) || rowSize <= 0) throw new Error(`${file}: bad row size ${rowSize} (rows ${rowCount})`);
  return { file, buf, rowCount, dataOffset, rowSize };
}
function u64(t, off) {
  for (let i = 0; i < 8; i++) if (t.buf[off + i] !== 0xfe) return Number(t.buf.readBigUInt64LE(off));
  return null;
}
function strAt(t, base, off) {
  const p = u64(t, base + off);
  if (!p) return "";
  let q = t.dataOffset + p;
  let s = "";
  while (q + 1 < t.buf.length) {
    const c = t.buf.readUInt16LE(q);
    if (c === 0) break;
    s += String.fromCharCode(c);
    q += 2;
  }
  return s;
}
function listAt(t, base, off) {
  const count = u64(t, base + off);
  const ptr = u64(t, base + off + 8);
  if (!count || !ptr) return [];
  const out = [];
  for (let i = 0; i < Math.min(Number(count), 2000); i++) {
    const v = u64(t, t.dataOffset + Number(ptr) + i * 16);
    if (v != null) out.push(v);
  }
  return out;
}

// ---------- monster tables ----------
const MV = { id: 0, type: 8, mods: 80, tags: 140, grantedEffects: 196, name: 260, damage: 268, life: 272, attackMs: 276, specialMods: 396, ailment: 676, bossBar: 776 };
const MT = { id: 0, isMinion: 12, armour: 13, evasion: 17, es: 21, spread: 25, resist: 29, altLife1: 45, altLife2: 46 };
const MS = { level: 0, damage: 8, monsterLife: 20, minionLife: 28, altLife1: 44, altLife2: 56, ailment: 64 };
const MB = { level: 0, bossLife: 4, bossDamage: 8, bossAilment: 100 };
const MD = { level: 0, life: 4, damage: 8 };
const WA = { id: 0, name: 8, level: 38, isMap: 228, bosses: 164 };

function loadMonsterTables() {
  const dir = CLIENT;
  const mv = loadDat(path.join(dir, "monstervarieties.datc64"));
  const mt = loadDat(path.join(dir, "monstertypes.datc64"));
  const ms = loadDat(path.join(dir, "defaultmonsterstats.datc64"));
  const mb = loadDat(path.join(dir, "monstermapbossdifficulty.datc64"));
  const md = loadDat(path.join(dir, "monstermapdifficulty.datc64"));
  const wa = exists(path.join(dir, "worldareas.datc64")) ? loadDat(path.join(dir, "worldareas.datc64")) : null;

  const types = [];
  for (let i = 0; i < mt.rowCount; i++) {
    const b = 4 + i * mt.rowSize;
    types.push({
      row: i,
      id: strAt(mt, b, MT.id),
      isMinion: mt.buf[b + MT.isMinion] === 1,
      armour: mt.buf.readInt32LE(b + MT.armour),
      evasion: mt.buf.readInt32LE(b + MT.evasion),
      es: mt.buf.readInt32LE(b + MT.es),
      spread: mt.buf.readInt32LE(b + MT.spread),
      altLife1: mt.buf[b + MT.altLife1] === 1,
      altLife2: mt.buf[b + MT.altLife2] === 1,
    });
  }

  const levels = new Map();
  for (let i = 0; i < ms.rowCount; i++) {
    const b = 4 + i * ms.rowSize;
    const level = Number(strAt(ms, b, MS.level));
    if (!level) continue;
    levels.set(level, {
      level,
      row: i,
      monsterLife: ms.buf.readInt32LE(b + MS.monsterLife),
      minionLife: ms.buf.readInt32LE(b + MS.minionLife),
      altLife1: ms.buf.readInt32LE(b + MS.altLife1),
      altLife2: ms.buf.readInt32LE(b + MS.altLife2),
      ailment: ms.buf.readInt32LE(b + MS.ailment),
      damage: ms.buf.readFloatLE(b + MS.damage),
    });
  }

  const mapBoss = new Map();
  for (let i = 0; i < mb.rowCount; i++) {
    const b = 4 + i * mb.rowSize;
    const level = mb.buf.readInt32LE(b + MB.level);
    mapBoss.set(level, {
      level,
      bossLife: mb.buf.readInt32LE(b + MB.bossLife),
      bossDamage: mb.buf.readInt32LE(b + MB.bossDamage),
      bossAilment: mb.buf.readInt32LE(b + MB.bossAilment),
    });
  }

  const mapDiff = new Map();
  for (let i = 0; i < md.rowCount; i++) {
    const b = 4 + i * md.rowSize;
    const level = md.buf.readInt32LE(b + MD.level);
    mapDiff.set(level, { level, life: md.buf.readInt32LE(b + MD.life), damage: md.buf.readInt32LE(b + MD.damage) });
  }

  const monsters = [];
  for (let i = 0; i < mv.rowCount; i++) {
    const b = 4 + i * mv.rowSize;
    const typeIndex = u64(mv, b + MV.type);
    monsters.push({
      row: i,
      id: strAt(mv, b, MV.id),
      name: strAt(mv, b, MV.name),
      typeIndex,
      type: typeIndex == null ? null : types[typeIndex] || null,
      life: mv.buf.readInt32LE(b + MV.life),
      damage: mv.buf.readInt32LE(b + MV.damage),
      attackMs: mv.buf.readInt32LE(b + MV.attackMs),
      ailment: mv.buf.readInt32LE(b + MV.ailment),
      bossBar: mv.buf[b + MV.bossBar] === 1,
      mods: listAt(mv, b, MV.mods),
      specialMods: listAt(mv, b, MV.specialMods),
      tags: listAt(mv, b, MV.tags),
      grantedEffects: listAt(mv, b, MV.grantedEffects),
    });
  }

  const areasByMonster = new Map();
  if (wa) {
    for (let i = 0; i < wa.rowCount; i++) {
      const b = 4 + i * wa.rowSize;
      const area = {
        row: i,
        id: strAt(wa, b, WA.id),
        name: strAt(wa, b, WA.name),
        level: wa.buf.readInt32LE(b + WA.level),
        isMap: wa.buf[b + WA.isMap] === 1,
      };
      for (const bossRow of listAt(wa, b, WA.bosses)) {
        if (!areasByMonster.has(bossRow)) areasByMonster.set(bossRow, []);
        areasByMonster.get(bossRow).push(area);
      }
    }
  }

  return { mv, mt, ms, mb, md, wa, types, levels, mapBoss, mapDiff, monsters, areasByMonster };
}

// ---------- optional Mods.datc64 ----------
const MOD = { id: 0, stat1: 30, stat2: 46, stat3: 62, stat4: 78, domain: 94, name: 98, generation: 106, stat5: 326, stat6: 439 };
let modsTable = null;
function loadMods(file) {
  if (!file) return null;
  const t = loadDat(file);
  return {
    ...t,
    byRow(row) {
      if (row < 0 || row >= t.rowCount) return null;
      const b = 4 + row * t.rowSize;
      const stats = [MOD.stat1, MOD.stat2, MOD.stat3, MOD.stat4, MOD.stat5, MOD.stat6]
        .map((off) => u64(t, b + off))
        .filter((v) => v != null);
      return {
        row,
        id: strAt(t, b, MOD.id),
        name: strAt(t, b, MOD.name),
        domain: t.buf.readInt32LE(b + MOD.domain),
        generation: t.buf.readInt32LE(b + MOD.generation),
        stats,
      };
    },
  };
}
if (MODS_FILE) {
  try { modsTable = loadMods(MODS_FILE); } catch (e) { console.warn(`[mods] ${e.message}`); }
}

// The Mods.datc64 row order can differ between 3.30 builds. These anchors cover both
// ends of the table; if the late ones fail, only KNOWN_MODS (4713, 13467, ...) are trusted.
const MOD_ANCHORS = [
  [4156, "MonsterMapBoss"],
  [4713, "CannotBeSlowedBelowValueBosses"],
  [13467, "MonsterCannotBeSlowed"],
  [23708, "StunRepeatImmunityMapBossSuper"],
  [32575, "PinnacleAtlasBoss"],
  [33191, "MonsterDroppedItemsInfluenceShaperBoss"],
];
let modsTrusted = false;
let modAnchorResults = [];
if (modsTable) {
  modAnchorResults = MOD_ANCHORS.map(([key, expected]) => {
    const row = modsTable.byRow(key);
    return { key, expected, actual: row?.id || null, ok: row?.id === expected };
  });
  modsTrusted = modAnchorResults.every((x) => x.ok);
}

// ---------- optional BuffDefinitions.datc64 ----------
const BUF = { id: 0, name: 18, stats: 26, stats2: 188, granted: 220 };
let buffsTable = null;
function loadBuffs(file) {
  if (!file) return null;
  const t = loadDat(file);
  return {
    ...t,
    byRow(row) {
      if (row < 0 || row >= t.rowCount) return null;
      const b = 4 + row * t.rowSize;
      return {
        row,
        id: strAt(t, b, BUF.id),
        name: strAt(t, b, BUF.name),
        stats: listAt(t, b, BUF.stats),
        stats2: listAt(t, b, BUF.stats2),
        granted: listAt(t, b, BUF.granted),
      };
    },
  };
}
if (BUFFS_FILE) {
  try { buffsTable = loadBuffs(BUFFS_FILE); } catch (e) { console.warn(`[buffdefs] ${e.message}`); }
}

// ---------- optional Tags.datc64 ----------
const TAG = { id: 0, hash: 8, display: 12, text: 20 };
let tagsTable = null;
function loadTags(file) {
  if (!file) return null;
  const t = loadDat(file);
  return {
    ...t,
    byRow(row) {
      if (row < 0 || row >= t.rowCount) return null;
      const b = 4 + row * t.rowSize;
      return { row, id: strAt(t, b, TAG.id), display: strAt(t, b, TAG.display), text: strAt(t, b, TAG.text) };
    },
  };
}
if (TAGS_FILE) {
  try { tagsTable = loadTags(TAGS_FILE); } catch (e) { console.warn(`[tags] ${e.message}`); }
}

const statsJson = maybeJson("Stats.json");
const statsById = new Map();
if (statsJson) for (const s of statsJson) statsById.set(s._index, s.Id);
function statName(id) { return statsById.get(id) || `stat:${id}`; }

// ---------- JSON skill tables (freeze chance / pin) ----------
let skillData = null;
function loadSkillData() {
  if (skillData) return skillData;
  const active = readJson("ActiveSkills.json");
  const ge = readJson("GrantedEffects.json");
  const ss = readJson("GrantedEffectStatSets.json");
  const gel = maybeJson("GrantedEffectsPerLevel.json");
  const activeByIndex = new Map(active.map((a) => [a._index, a]));
  const geByStatSet = new Map();
  for (const g of ge) {
    if (g.StatSet1 == null) continue;
    if (!geByStatSet.has(g.StatSet1)) geByStatSet.set(g.StatSet1, []);
    geByStatSet.get(g.StatSet1).push(g);
  }
  skillData = { active, ge, ss, gel, activeByIndex, geByStatSet };
  return skillData;
}
function statSetSkills(statSet) {
  const { activeByIndex, geByStatSet } = loadSkillData();
  const out = [];
  for (const g of geByStatSet.get(statSet) || []) {
    const a = activeByIndex.get(g.ActiveSkill);
    if (a) out.push({ ge: g, skill: a });
  }
  return out;
}

// ---------- pinnacle one-bar HP ----------
let pinnacleByRow = null;
function loadPinnacle() {
  if (pinnacleByRow) return pinnacleByRow;
  pinnacleByRow = new Map();
  if (!exists(PINNACLE)) return pinnacleByRow;
  const j = JSON.parse(fs.readFileSync(PINNACLE, "utf8"));
  for (const e of j.encounters || []) {
    const base = e.base || {};
    for (const d of base.detail || []) {
      if (d.row == null) continue;
      pinnacleByRow.set(d.row, {
        id: e.id,
        name: e.name,
        level: e.areaLevel,
        hp: base.firstPhaseHpRaw,
        phaseModel: e.phaseModel,
      });
    }
  }
  return pinnacleByRow;
}

// ---------- helpers ----------
function isBossMonster(m) {
  if (flag("normal")) return false;
  if (flag("boss")) return true;
  return m.bossBar || m.life >= 1000 || /boss|shaper|maven|sirus|elder|exarch|eater|atziri/i.test(m.id);
}
function areaFor(m) {
  const areas = tables.areasByMonster.get(m.row) || [];
  if (!areas.length) return null;
  return areas.slice().sort((a, b) => b.level - a.level)[0];
}
function resolveMonster(query, { first = false, auto = false } = {}) {
  if (!query) return null;
  const q = norm(query);
  const exactId = tables.monsters.find((m) => norm(m.id) === q);
  if (exactId) return [exactId];
  const exactName = tables.monsters.filter((m) => norm(m.name) === q);
  if (exactName.length) {
    if (auto && exactName.length > 1) {
      const pin = loadPinnacle();
      const pinned = exactName.filter((m) => pin.has(m.row));
      const exactPin = pinned.filter((m) => norm(pin.get(m.row)?.name) === q);
      if (exactPin.length === 1) return exactPin;
      if (pinned.length === 1) return pinned;
      const bars = exactName.filter((m) => m.bossBar);
      if (bars.length === 1) return bars;
      const withArea = exactName.filter((m) => tables.areasByMonster.has(m.row));
      if (withArea.length === 1) return withArea;
      return exactName.slice().sort((a, b) => Number(b.bossBar) - Number(a.bossBar) || a.row - b.row).slice(0, 1);
    }
    const sorted = exactName.slice().sort((a, b) => {
      const pa = loadPinnacle().has(a.row) ? 0 : 1;
      const pb = loadPinnacle().has(b.row) ? 0 : 1;
      return pa - pb || Number(b.bossBar) - Number(a.bossBar) || a.row - b.row;
    });
    return first ? sorted.slice(0, 1) : (auto ? sorted : sorted);
  }
  const sub = tables.monsters.filter((m) => norm(m.id).includes(q) || norm(m.name).includes(q));
  return first ? sub.slice(0, 1) : sub;
}
function modInfo(key) {
  const known = KNOWN_MODS.get(key);
  if (!modsTrusted) {
    return {
      key,
      id: known?.id || null,
      effect: known?.effect || null,
      source: known ? "built-in" : "raw",
      stats: [],
      warning: known ? null : "Mods.datc64 is from a different 3.30 build; the row name is not trusted",
    };
  }
  const row = modsTable ? modsTable.byRow(key) : null;
  return {
    key,
    id: row?.id || known?.id || null,
    effect: known?.effect || null,
    source: row ? "Mods.datc64" : known ? "built-in" : null,
    stats: row?.stats || [],
    warning: null,
  };
}
function freezeCaps(m) {
  const caps = [];
  for (const key of m.mods) {
    if (key === 4713) caps.push({ key, id: "CannotBeSlowedBelowValueBosses", cap: "50% action speed", effect: "freeze cannot fully stop this enemy" });
    if (key === 13467) caps.push({ key, id: "MonsterCannotBeSlowed", cap: "no slowdown", effect: "freeze does not lower action speed" });
  }
  return caps;
}

function freezeReport(m, optsIn = {}) {
  const p = loadPinnacle().get(m.row) || null;
  const area = areaFor(m);
  const level = Number(optsIn.level ?? p?.level ?? opt("level", area?.level ?? 83));
  const isMap = optsIn.isMap ?? (area ? area.isMap : true);
  const isBoss = isBossMonster(m);
  const lv = tables.levels.get(level);
  if (!lv) throw new Error(`no DefaultMonsterStats row for level ${level}`);
  const mb = tables.mapBoss.get(level) || { bossLife: 0, bossAilment: 0 };
  const md = tables.mapDiff.get(level) || { life: 0 };
  const bossAilMult = isBoss ? 1 + mb.bossAilment / 100 : 1;
  const bossLife = isBoss ? mb.bossLife / 100 : 0;
  const mapLife = isMap ? md.life / 100 : 0;
  const rarity = isBoss ? 7.98 : 1;
  const thresholdLow = lv.ailment * (m.ailment / 100) * rarity * (1 + bossLife) * bossAilMult;
  const thresholdHigh = lv.ailment * (m.ailment / 100) * rarity * (1 + bossLife + mapLife) * bossAilMult;
  const hp = optsIn.hp ?? p?.hp ?? (opt("hp") != null ? Number(opt("hp")) : null);
  const mapFactor = isBoss && isMap ? (1 + bossLife) / (1 + bossLife + mapLife) : 1;
  const thresholdHp = hp != null ? hp * (m.ailment / m.life) * bossAilMult * mapFactor : null;
  const threshold = thresholdHp ?? thresholdLow;
  const durationMod = Number(optsIn.durationMod ?? opt("duration-mod", 1));
  const asThough = Number(optsIn.asThough ?? opt("as-though", 1));
  const hit = optsIn.hit ?? (opt("hit") != null ? Number(opt("hit")) : null);
  const duration = hit != null && threshold > 0
    ? Math.min(3, 6 * hit * durationMod * asThough / threshold)
    : null;
  return {
    monster: m,
    area,
    pinnacle: p,
    level,
    isMap,
    isBoss,
    baseAilment: lv.ailment,
    bossAilMult,
    bossLifePct: bossLife * 100,
    mapLifePct: mapLife * 100,

    threshold,
    thresholdLow,
    thresholdHigh,
    thresholdHp,
    mapFactor,
    hp,
    durationMod,
    asThough,
    hit,
    duration,
    caps: freezeCaps(m),
  };
}

// ---------- commands ----------
function cmdCheck() {
  const checks = [];
  const add = (name, ok, detail, warn = false) => checks.push({ name, ok: !!ok, warn: !!warn, detail });
  try {
    const t = tables;
    add("MonsterVarieties row size", t.mv.rowSize === 794, `rowSize ${t.mv.rowSize}, rows ${t.mv.rowCount}`);
    const shaper = t.monsters[5385];
    add("MonsterVarieties anchor 5385", shaper && /TheShaperBoss/.test(shaper.id) && shaper.life === 2560 && shaper.ailment === 504,
      shaper ? `${shaper.id} life ${shaper.life} ailment ${shaper.ailment}` : "row 5385 missing");
    const m84 = t.levels.get(84);
    add("DefaultMonsterStats level 84", m84 && m84.monsterLife === 16265 && m84.ailment === 16265,
      m84 ? `life ${m84.monsterLife}, ailment ${m84.ailment}` : "level 84 missing");
    const mb84 = t.mapBoss.get(84);
    add("MonsterMapBossDifficulty 84", mb84 && mb84.bossAilment === -53, mb84 ? `BossAilmentPercentDecrease ${mb84.bossAilment}` : "missing");
    const md84 = t.mapDiff.get(84);
    add("MonsterMapDifficulty 84", md84 && md84.life === 117, md84 ? `LifePercentIncrease ${md84.life}` : "missing");
  } catch (e) {
    add("monster tables", false, e.message);
  }

  const statChecks = [
    ["is_frozen", STAT.isFrozen],
    ["action_speed_-%_from_freeze", STAT.freezeActionSpeed],
    ["no_movement_speed", STAT.noMovementSpeed],
    ["rain_of_arrows_pin", STAT.rainOfArrowsPin],
  ];
  for (const [name, id] of statChecks) add(`Stats.json ${id}`, statName(id) === name, `${id} -> ${statName(id)}`);

  try {
    const { ss } = loadSkillData();
    const bear = ss.find((s) => s._index === 2130);
    add("Bear Trap 2130 no_movement_speed", bear && (bear.ImplicitStats || []).includes(STAT.noMovementSpeed), bear ? `stats ${(bear.ImplicitStats || []).join(",")}` : "missing");
    const vaal = ss.find((s) => s._index === 9810);
    add("Vaal RoA 9810 has no pin", vaal && !(vaal.ImplicitStats || []).includes(STAT.rainOfArrowsPin), vaal ? `stats ${(vaal.ImplicitStats || []).join(",")}` : "missing");
  } catch (e) {
    add("skill tables", false, e.message);
  }

  if (modsTable) {
    for (const a of modAnchorResults) add(`Mods.datc64 ${a.key}`, a.ok, `${a.actual || "missing"} (expected ${a.expected})`, !a.ok);
    add("Mods.datc64 full anchors", modsTrusted,
      modsTrusted ? "4156/4713/13467/23708/32575/33191 match" : "different 3.30 build: only built-in keys 4156/4713/13467 are trusted; mod names after the drift are not",
      !modsTrusted);
  } else {
    add("Mods.datc64", false, "not found (optional; pass --mods for mod names)", true);
  }

  if (buffsTable) {
    let frozen = null;
    for (let i = 0; i < buffsTable.rowCount && !frozen; i++) {
      const b = buffsTable.byRow(i);
      if (b && b.id === "frozen") frozen = b;
    }
    const statOk = frozen && frozen.stats.some((id) => statName(id) === "action_speed_-%_from_freeze");
    if (statOk) add("BuffDefinitions frozen", true, `frozen stats ${frozen.stats.map(statName).join(",")}`);
    else add("BuffDefinitions version", false, "not the 3.30 table (stat indices do not match the selected Stats.json); ignored", true);
  } else {
    add("BuffDefinitions.datc64", false, "not found (optional; pass --buffdefs for buff stats)", true);
  }

  if (tagsTable) {
    const local = isUnder(TAGS_FILE, CLIENT);
    add("Tags.datc64", local, `${tagsTable.rowCount} rows${local ? "" : " (fallback file, not the 3.30 snapshot; tag names may differ)"}`, !local);
  } else add("Tags.datc64", false, "not found (optional; pass --tags for tag names)", true);

  if (flag("json")) {
    console.log(JSON.stringify({ client: CLIENT, json: JSON_DIR, mods: MODS_FILE, buffs: BUFFS_FILE, checks }, null, 2));
  } else {
    console.log(`client: ${CLIENT}`);
    console.log(`json:   ${JSON_DIR}`);
    console.log(`mods:   ${MODS_FILE || "—"}`);
    console.log(`buffs:  ${BUFFS_FILE || "—"}`);
    for (const c of checks) {
      const label = c.ok ? "PASS" : c.warn ? "WARN" : "FAIL";
      console.log(`  ${label} ${c.name}: ${c.detail}`);
    }
  }
  const failed = checks.some((c) => !c.ok && !c.warn);
  const warned = checks.some((c) => !c.ok && c.warn);
  if (!flag("json")) {
    console.log(failed ? "RESULT: FAIL" : warned ? "RESULT: PASS (core), WARN (optional data)" : "RESULT: PASS");
  }
  process.exit(failed || (flag("strict") && warned) ? 1 : 0);
}

function cmdMonster() {
  const query = rest.join(" ").trim();
  const row = opt("row") != null ? Number(opt("row")) : null;
  const list = row != null ? [tables.monsters[row]].filter(Boolean) : resolveMonster(query);
  if (!list) { console.error("usage: client_probe.mjs monster <name|id>"); process.exit(2); }
  if (list.length > 1 && !flag("first")) {
    console.log(`${list.length} matches for "${query}":`);
    for (const m of list.slice(0, 30)) console.log(`  row ${m.row}  ${m.name || "(no name)"}  ${m.id}`);
    if (list.length > 30) console.log(`  ... ${list.length - 30} more`);
    process.exit(0);
  }
  const m = list[0];
  const area = areaFor(m);
  const p = loadPinnacle().get(m.row);
  const mods = m.mods.map(modInfo);
  const out = {
    row: m.row,
    id: m.id,
    name: m.name,
    lifeMultiplier: m.life,
    ailmentThresholdMultiplier: m.ailment,
    damageMultiplier: m.damage,
    attackMs: m.attackMs,
    bossBar: m.bossBar,
    type: m.type ? { id: m.type.id, altLife1: m.type.altLife1, altLife2: m.type.altLife2 } : null,
    area: area ? { id: area.id, name: area.name, level: area.level, isMap: area.isMap } : null,
    pinnacle: p || null,
    mods,
  };
  if (flag("json")) {
    console.log(JSON.stringify(out, null, 2));
  } else {
    console.log(`${m.name || "(no name)"}  [row ${m.row}]`);
    console.log(`  id: ${m.id}`);
    console.log(`  life ${m.life}%  ailment ${m.ailment}%  damage ${m.damage}%  attack ${m.attackMs} ms  bossBar ${m.bossBar}`);
    console.log(`  type: ${m.type ? `${m.type.id} (altLife1 ${m.type.altLife1}, altLife2 ${m.type.altLife2})` : "—"}`);
    console.log(`  area: ${area ? `${area.id} / ${area.name} L${area.level} isMap ${area.isMap}` : "—"}`);
    if (p) console.log(`  pinnacle: ${p.name} (${p.id}) L${p.level}, one-bar HP ${fmt(p.hp)}`);
    if (mods.length) {
      console.log("  mods:");
      for (const x of mods) console.log(`    ${x.key}  ${x.id || "?"}${x.effect ? `  — ${x.effect}` : ""}${x.warning ? `  [${x.warning}]` : ""}`);
    } else {
      console.log("  mods: none");
    }
  }
}

function cmdFreeze() {
  const query = rest.join(" ").trim();
  const row = opt("row") != null ? Number(opt("row")) : null;
  const list = row != null ? [tables.monsters[row]].filter(Boolean) : resolveMonster(query, { first: flag("first"), auto: true });
  if (!list) { console.error("usage: client_probe.mjs freeze <name|id> [--level N] [--hit N] [--duration-mod X] [--as-though X]"); process.exit(2); }
  if (list.length > 1) {
    console.log(`${list.length} matches for "${query}":`);
    for (const m of list.slice(0, 30)) console.log(`  row ${m.row}  ${m.name || "(no name)"}  ${m.id}`);
    process.exit(0);
  }
  const m = list[0];
  const r = freezeReport(m);
  const mods = m.mods.map(modInfo);
  const out = {
    monster: { row: m.row, id: m.id, name: m.name },
    level: r.level,
    isMap: r.isMap,
    isBoss: r.isBoss,
    area: r.area,
    baseAilment: r.baseAilment,
    varietyLife: m.life,
    varietyAilment: m.ailment,
    bossAilmentMultiplier: r.bossAilMult,
    bossLifePct: r.bossLifePct,
    mapLifePct: r.mapLifePct,
    threshold: r.threshold,
    thresholdLow: r.thresholdLow,
    thresholdHigh: r.thresholdHigh,
    thresholdHp: r.thresholdHp,
    mapFactor: r.mapFactor,
    hp: r.hp,
    requiredHit: {
      min0_3s: r.threshold * 0.05,
      oneSecond: r.threshold / 6,
      threeSeconds: r.threshold * 0.5,
    },
    durationMod: r.durationMod,
    asThough: r.asThough,
    hit: r.hit,
    duration: r.duration,
    freezeCaps: r.caps,
    mods,
  };
  if (flag("json")) {
    console.log(JSON.stringify(out, null, 2));
    return;
  }
  console.log(`${m.name || "(no name)"}  [row ${m.row}]  L${r.level}${r.isMap ? " map" : ""}${r.isBoss ? " boss" : ""}`);
  console.log(`  id: ${m.id}`);
  console.log(`  variety: life ${m.life}%  ailment ${m.ailment}%`);
  console.log(`  base ailment threshold (level ${r.level}): ${fmt(r.baseAilment)}`);
  console.log(`  boss ailment multiplier: ${r.bossAilMult.toFixed(2)}x` + (r.isBoss ? `  (BossAilmentPercentDecrease ${(r.bossAilMult * 100 - 100).toFixed(0)}%)` : ""));
  if (r.thresholdHp != null) {
    console.log(`  threshold: ${fmt(r.threshold)}  (from HP ${fmt(r.hp)} x ${(m.ailment / m.life).toFixed(4)} x ${r.bossAilMult.toFixed(2)} x mapFactor ${r.mapFactor.toFixed(4)})`);
    console.log(`  model range: ${fmt(r.thresholdLow)} (map life not applied) .. ${fmt(r.thresholdHigh)} (map life applied)`);
  } else {
    console.log(`  threshold: ${fmt(r.threshold)}  (model range ${fmt(r.thresholdLow)} .. ${fmt(r.thresholdHigh)})`);
  }
  console.log(`  cold hit for 0.3s: ${fmt(r.threshold * 0.05)}   1s: ${fmt(r.threshold / 6)}   3s: ${fmt(r.threshold * 0.5)}`);
  console.log(`  duration mod x${r.durationMod}, freeze-as-though x${r.asThough} (applied to the hit)`);
  if (r.hit != null) {
    if (r.duration < 0.3) console.log(`  hit ${fmt(r.hit)} -> ${r.duration.toFixed(3)}s: below 0.3s, freeze is discarded`);
    else console.log(`  hit ${fmt(r.hit)} -> ${r.duration.toFixed(3)}s (cap 3s)`);
  }
  if (r.caps.length) {
    for (const c of r.caps) console.log(`  freeze cap: ${c.cap} — ${c.id} (mod key ${c.key}): ${c.effect}`);
  } else {
    console.log("  freeze cap: none found in this row — full action-speed stop is possible (unless another mechanic/phase intervenes)");
  }
  if (mods.length) {
    console.log("  mods:");
    for (const x of mods) console.log(`    ${x.key}  ${x.id || "?"}${x.effect ? `  — ${x.effect}` : ""}${x.warning ? `  [${x.warning}]` : ""}`);
    if (!modsTable) console.log("  note: Mods.datc64 not found; only built-in 4156/4713/13467 are named.");
    else if (!modsTrusted) console.log("  note: Mods.datc64 is a different build; only built-in 4156/4713/13467 are trusted (see check).");
  }
}

function cmdPin() {
  const { ss } = loadSkillData();
  const wanted = new Set([2129, 2130, 2131, 2132, 2133, 1367, 1372, 1374, 9804, 9810]);
  const rows = [];
  for (const s of ss) {
    if (!wanted.has(s._index)) continue;
    const stats = s.ImplicitStats || [];
    const constStats = s.ConstantStats || [];
    const constVals = s.ConstantStatsValues || [];
    const names = [];
    for (const sk of statSetSkills(s._index)) {
      names.push({ id: sk.skill.Id, name: sk.skill.DisplayedName || sk.skill.Id, ge: sk.ge.Id, description: sk.skill.Description || "" });
    }
    rows.push({
      statSet: s._index,
      id: s.Id,
      skills: names,
      noMovement: stats.includes(STAT.noMovementSpeed),
      pin: stats.includes(STAT.rainOfArrowsPin),
      maim: stats.includes(3879),
      constants: constStats.map((k, i) => ({ stat: statName(k), value: constVals[i] })),
    });
  }
  const filter = rest.join(" ").trim().toLowerCase();
  const filtered = filter ? rows.filter((r) => (r.id + " " + r.skills.map((s) => s.id + " " + s.name).join(" ")).toLowerCase().includes(filter)) : rows;
  if (flag("json")) {
    console.log(JSON.stringify(filtered, null, 2));
    return;
  }
  console.log("Pin / immobilise in 3.30 client data");
  console.log("  pin/no_movement_speed = movement only; it does not stop attacks or casts.");
  console.log("  freeze = action speed; it stops movement and actions unless a boss minimum-action-speed mod applies.");
  console.log("");
  for (const r of filtered) {
    const skills = r.skills.map((s) => `${s.name} (${s.id}; GE ${s.ge})`).join(", ") || "(no active skill)";
    const tags = [r.noMovement ? "no_movement_speed" : null, r.pin ? "rain_of_arrows_pin" : null, r.maim ? "maim" : null].filter(Boolean).join(" + ") || "—";
    console.log(`  ${r.id} [${r.statSet}] — ${skills}`);
    console.log(`    stats: ${tags}`);
    if (r.constants.length) console.log(`    constants: ${r.constants.map((c) => `${c.stat}=${c.value}`).join(", ")}`);
    const d = r.skills.map((s) => s.description).find(Boolean);
    if (d) console.log(`    desc: ${d.slice(0, 220)}${d.length > 220 ? "…" : ""}`);
  }
  console.log("");
  console.log("Bear Trap: cooldown 4000 ms, stored uses 3 (GrantedEffectsPerLevel.json, GE 2121/2124).");
  console.log("Current Vaal Rain of Arrows (stat set 9810) has no pin; it has maim. The old/monster stat sets (1367/1372/1374/9804) have the pin flag.");
}

function cmdMod() {
  const keys = rest.map(Number).filter((n) => Number.isInteger(n) && n >= 0);
  if (!keys.length) { console.error("usage: client_probe.mjs mod <row> [<row> ...]"); process.exit(2); }
  const out = keys.map((key) => modInfo(key));
  if (flag("json")) { console.log(JSON.stringify(out, null, 2)); return; }
  for (const x of out) {
    console.log(`key ${x.key}: ${x.id || "?"}  (${x.source || "not found"})`);
    if (x.effect) console.log(`  effect: ${x.effect}`);
    if (x.stats.length) console.log(`  stats: ${x.stats.map((id) => `${id} ${statName(id)}`).join(", ")}`);
  }
}

function cmdStat() {
  const q = rest.join(" ").trim();
  if (!q) { console.error("usage: client_probe.mjs stat <id|name>"); process.exit(2); }
  if (!statsJson) { console.error("Stats.json not found"); process.exit(2); }
  const byId = Number(q);
  const hit = Number.isInteger(byId) ? statsJson.find((s) => s._index === byId) : statsJson.find((s) => s.Id === q);
  if (!hit) { console.log(`not found: ${q}`); process.exit(1); }
  console.log(`${hit._index}  ${hit.Id}`);
}

function cmdTags() {
  const q = rest.join(" ").trim();
  if (!tagsTable) { console.error(`Tags.datc64 not found (pass --tags).`); process.exit(2); }
  if (!q) { console.error("usage: client_probe.mjs tags <id|text>"); process.exit(2); }
  if (!isUnder(TAGS_FILE, CLIENT)) console.warn(`[tags] ${TAGS_FILE} is not inside ${CLIENT}; tag names may differ from 3.30.0d.`);
  const needle = q.toLowerCase();
  const hits = [];
  for (let i = 0; i < tagsTable.rowCount; i++) {
    const t = tagsTable.byRow(i);
    if (!t) continue;
    if (t.id.toLowerCase().includes(needle) || t.display.toLowerCase().includes(needle) || t.text.toLowerCase().includes(needle)) hits.push(t);
  }
  if (!hits.length) { console.log(`not found: ${q}`); process.exit(1); }
  for (const t of hits.slice(0, 100)) console.log(`${t.row}  ${t.id}${t.display ? `  (${t.display})` : ""}${t.text ? `  ${t.text}` : ""}`);
  if (hits.length > 100) console.log(`... ${hits.length - 100} more`);
}

function cmdBuff() {
  const q = rest.join(" ").trim();
  if (!buffsTable) { console.error(`BuffDefinitions.datc64 not found (pass --buffdefs).`); process.exit(2); }
  if (!q) { console.error("usage: client_probe.mjs buff <id|name>"); process.exit(2); }
  let frozen = null;
  for (let i = 0; i < buffsTable.rowCount && !frozen; i++) {
    const b = buffsTable.byRow(i);
    if (b && b.id === "frozen") frozen = b;
  }
  if (!frozen || !frozen.stats.some((id) => statName(id) === "action_speed_-%_from_freeze")) {
    console.warn(`[buffdefs] stat indices do not match ${path.join(JSON_DIR, "Stats.json")}; this is not the 3.30 table (see check).`);
  }
  const needle = q.toLowerCase();
  const hits = [];
  for (let i = 0; i < buffsTable.rowCount; i++) {
    const b = buffsTable.byRow(i);
    if (!b) continue;
    if (b.id.toLowerCase().includes(needle) || b.name.toLowerCase().includes(needle)) hits.push(b);
  }
  if (!hits.length) { console.log(`not found: ${q}`); process.exit(1); }
  for (const b of hits.slice(0, 30)) {
    console.log(`${b.row}  ${b.id}  ${b.name ? `(${b.name})` : ""}`);
    if (b.stats.length) console.log(`  stats: ${b.stats.map((id) => `${id} ${statName(id)}`).join(", ")}`);
    if (b.stats2.length) console.log(`  stats2: ${b.stats2.map((id) => `${id} ${statName(id)}`).join(", ")}`);
  }
  if (hits.length > 30) console.log(`... ${hits.length - 30} more`);
}

function help() {
  console.log(`client_probe.mjs — 3.30 client tables for extreme cases (PoB first)\n`);
  console.log(`  check [--strict] [--json]`);
  console.log(`  monster <name|id> [--row N] [--json]`);
  console.log(`  freeze <name|id> [--row N] [--level N] [--hp N] [--hit N] [--duration-mod X] [--as-though X] [--json]`);
  console.log(`  pin [--skill <text>] [--json]`);
  console.log(`  mod <row> ...`);
  console.log(`  stat <id|name>`);
  console.log(`  buff <id|name>`);
  console.log(`  tags <id|text>`);
  console.log(`\nOptions: --client <dir> --json-dir <dir> --mods <file> --buffdefs <file> --tags <file>`);
  console.log(`Defaults: client ${DEFAULT_CLIENT}`);
  console.log(`          json   ${DEFAULT_JSON}`);
  console.log(`\nRead tools/client/README.md before using the output in a report.`);
}

let tables;
try {
  if (cmd !== "help" && cmd !== "stat" && cmd !== "buff" && cmd !== "tags") tables = loadMonsterTables();
} catch (e) {
  console.error(`[client] ${e.message}`);
  console.error(`Pass --client <dir> with the 3.30 .datc64 tables (see tools/client/README.md).`);
  process.exit(2);
}

switch (cmd) {
  case "check": cmdCheck(); break;
  case "monster": cmdMonster(); break;
  case "freeze": cmdFreeze(); break;
  case "pin": cmdPin(); break;
  case "mod": cmdMod(); break;
  case "stat": cmdStat(); break;
  case "buff": cmdBuff(); break;
  case "tags": cmdTags(); break;
  case "help": help(); break;
  default:
    console.error(`unknown command: ${cmd}`);
    help();
    process.exit(2);
}
