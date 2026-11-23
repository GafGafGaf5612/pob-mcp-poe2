#!/usr/bin/env node
/*
 * shrine_check.mjs — shrine mechanics of Path of Exile 3.30 (PoB source).
 *
 * What it does:
 *   - extracts every player shrine flag, its config entry and its modelled stats
 *     from the installed PoB source (CalcPerform.lua / CalcSetup.lua / ConfigOptions.lua);
 *   - extracts every shrine source in item / skill / ascendancy data;
 *   - compares the live extraction with tools/data/shrines.json (the reviewed snapshot);
 *   - fails when the mechanics changed, warns when only source files changed.
 *
 * Commands:
 *   node tools/shrine/shrine_check.mjs check [--strict] [--json]
 *   node tools/shrine/shrine_check.mjs sync
 *   node tools/shrine/shrine_check.mjs list
 *   node tools/shrine/shrine_check.mjs show "Echoing"
 *   node tools/shrine/shrine_check.mjs calc "Echoing" --effect 155
 *   node tools/shrine/shrine_check.mjs sources
 *   node tools/shrine/shrine_check.mjs probe
 *
 * Evidence and full tables: tools/shrine/README.md.
 */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { POB_SRC, pobSrc, hasPobSrc } from "../lib/pobsrc.mjs";
import { ROOT, dataOut } from "../lib/paths.mjs";

const DATA = dataOut("shrines.json");
const SNAPSHOT_VERSION = 1;

// Independent invariants: a PoB update that adds/removes/renames a shrine, item or
// node fails `check` even after `sync`, until this list and README.md are reviewed.
const EXPECTED = {
  counts: { regular: 14, lesser: 6, blood: 5 },
  flags: new Set([
    "AccelerationShrine",
    "BrutalShrine",
    "DiamondShrine",
    "DivineShrine",
    "EchoingShrine",
    "GloomShrine",
    "GreaterFreezingShrine",
    "GreaterShockingShrine",
    "GreaterSkeletalShrine",
    "ImpenetrableShrine",
    "MassiveShrine",
    "ReplenishingShrine",
    "ResistanceShrine",
    "ResonatingShrine",
    "LesserAccelerationShrine",
    "LesserBrutalShrine",
    "LesserImpenetrableShrine",
    "LesserMassiveShrine",
    "LesserReplenishingShrine",
    "LesserResistanceShrine",
    "BloodShrineOfRats",
    "BloodShrineOfLocusts",
    "BloodShrineOfToads",
    "BloodShrineOfCrows",
    "BloodShrineOfBats",
  ]),
  uniques: new Set([
    "Blunderbore",
    "Screams of the Desiccated",
    "The Covetous Dark",
    "The Golden Charlatan",
    "The Gull",
    "Waxen Soul",
  ]),
  viscera: new Set(["Greater Incarnation of Dread's Head"]),
  modIdCount: 29,
  maxResistCap: 90,
  tree: { harmonyNode: 61372, smallNode: 46952, shrineLineCount: 4 },
  skills: {
    createDurationMs: 10000,
    createChanceOnKill: 100,
    createLevel1Cooldown: 20,
    createLevel20Cooldown: 10,
    toadRadius: 15,
    toadCooldown: 0.15,
    toadUses: 3,
  },
};

const FILES = [
  "GameVersions.lua",
  "Modules/CalcPerform.lua",
  "Modules/CalcSetup.lua",
  "Modules/ConfigOptions.lua",
  "Modules/Data.lua",
  "Modules/ModParser.lua",
  "Data/ModCache.lua",
  "Data/ModItemExclusive.lua",
  "Data/Vestigial.lua",
  "Data/Viscera.lua",
  "Data/Crucible.lua",
  "Data/Skills/other.lua",
  "Data/Uniques/helmet.lua",
  "Data/Uniques/body.lua",
  "Data/Uniques/belt.lua",
  "Data/Uniques/sword.lua",
  "Data/Uniques/claw.lua",
  "TreeData/3_30/tree.lua",
];

// Mods whose ID does not contain "Shrine" but which are shrine sources.
const EXTRA_MOD_IDS = new Set([
  "EyethiefModBenevolenceBossUnique__1",
  "VisceraModIncarnationofDreadUber",
]);

const args = process.argv.slice(2);
const { opts, pos } = parseArgs(args);
const cmd = pos[0] && !pos[0].startsWith("-") ? pos[0] : "help";
const positional = pos.slice(cmd === "help" ? 0 : 1);

function parseArgs(argv) {
  const opts = {};
  const pos = [];
  const FLAGS = new Set(["strict", "json", "help", "live", "quiet"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      if (FLAGS.has(key)) opts[key] = true;
      else if (argv[i + 1] && !argv[i + 1].startsWith("--")) opts[key] = argv[++i];
      else opts[key] = true;
    } else {
      pos.push(a);
    }
  }
  return { opts, pos };
}
const opt = (name, fallback = null) => opts[name] ?? fallback;
const flag = (name) => opts[name] === true;

function readText(rel) {
  return fs.readFileSync(pobSrc(rel), "utf8");
}
function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}
function round2(v) {
  return Math.round(v * 100) / 100;
}
function unescapeLua(s) {
  return String(s)
    .replace(/\\n/g, "\n")
    .replace(/\\t/g, "\t")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");
}
function num(re, text) {
  const m = text.match(re);
  return m ? Number(m[1]) : null;
}
function category(flagName) {
  if (/^Lesser/.test(flagName)) return "lesser";
  if (/^Blood/.test(flagName)) return "blood";
  return "regular";
}
function humanName(flagName) {
  return flagName
    .replace(/Shrine$/, "")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/^Blood Shrine Of /, "Blood Shrine of ")
    .replace(/^Lesser /, "Lesser ")
    .replace(/^Greater /, "Greater ");
}
function stableSort(arr, key = "flag") {
  return [...arr].sort((a, b) => String(a[key]).localeCompare(String(b[key])));
}

/* ------------------------------------------------------------------ extract */

function extract() {
  if (!hasPobSrc()) {
    throw new Error(`PoB source not found: ${POB_SRC}. Set POB_PATH in .mcp.json.`);
  }
  const treeVersion = extractTreeVersion();
  const clientData = extractClientDataVersions();
  const maxResistCap = num(/MaxResistCap\s*=\s*([\d.]+)/, readText("Modules/Data.lua"));

  const flags = extractFlags();
  const shrines = extractShrines();
  const config = extractConfig(shrines);
  const items = extractUniqueItems();
  const viscera = items.filter((x) => x.kind === "Viscera");
  const uniques = items.filter((x) => x.kind === "Unique");
  const modIds = extractModIds();
  const tree = extractTree();
  const skills = extractSkills();
  const crucible = extractCrucible();
  const vestigial = extractVestigial();
  const bugMarkers = extractBugMarkers();
  const counts = {
    regular: shrines.filter((s) => category(s.flag) === "regular").length,
    lesser: shrines.filter((s) => category(s.flag) === "lesser").length,
    blood: shrines.filter((s) => category(s.flag) === "blood").length,
  };

  const sourceHashes = {};
  for (const rel of FILES) {
    const abs = pobSrc(rel);
    sourceHashes[rel] = fs.existsSync(abs) ? sha256(abs) : null;
  }

  return {
    snapshotVersion: SNAPSHOT_VERSION,
    generatedAt: new Date().toISOString(),
    meta: {
      pobSrc: POB_SRC,
      treeVersion,
      clientData,
      maxResistCap,
    },
    counts,
    flags: stableSort(flags),
    shrines: stableSort(shrines),
    config: stableSort(config, "configVar"),
    sources: {
      uniques: stableSort(uniques, "name"),
      viscera: stableSort(viscera, "name"),
      modIds,
      tree,
      skills,
      crucible,
      vestigial,
    },
    bugMarkers,
    sourceHashes,
  };
}

function extractTreeVersion() {
  const text = readText("GameVersions.lua");
  const m = text.match(/treeVersionList\s*=\s*\{([\s\S]*?)\}/);
  if (!m) throw new Error("treeVersionList not found in GameVersions.lua");
  const versions = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
  return versions[versions.length - 1] || null;
}

function extractClientDataVersions() {
  const dir = path.join(ROOT, "client-data");
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort();
}

function extractFlags() {
  const lines = readText("Modules/CalcSetup.lua").split(/\r?\n/);
  const out = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const m = line.match(/modDB:NewMod\("([^"]+)", "FLAG", true, "Base", \{ type = "Condition", var = "([^"]+)" \}(.*)$/);
    if (!m) continue;
    if (!/Shrine/.test(m[1])) continue;
    const neg = m[3].match(/\{ type = "Condition", var = "([^"]+)", neg = true \}/);
    out.push({
      flag: m[1],
      condition: m[2],
      suppressedBy: neg ? neg[1] : null,
      line: i + 1,
    });
  }
  return out;
}

function extractShrines() {
  const lines = readText("Modules/CalcPerform.lua").split(/\r?\n/);
  const start = lines.findIndex((l) => l.includes("-- Shrine Buffs:"));
  const end = lines.findIndex((l, i) => i > start && l.includes("if env.mode_effective then"));
  if (start < 0 || end < 0) throw new Error("shrine block not found in Modules/CalcPerform.lua");

  const byFlag = new Map();
  let current = null;
  for (let i = start; i < end; i++) {
    const line = lines[i];
    const fm = line.match(/if modDB:Flag\(nil, "([^"]+)"\)/);
    if (fm) {
      current = fm[1];
      if (!byFlag.has(current)) byFlag.set(current, []);
    }
    const nm = line.match(/modDB:NewMod\("([^"]+)", "([^"]+)", (.*), "([^"]+)"(?:,.*)?\)\s*$/);
    if (!nm || !current) continue;
    const [, stat, mode, exprRaw, label] = nm;
    const expr = exprRaw.trim();
    const val = parseValue(expr);
    byFlag.get(current).push({
      stat,
      mode,
      base: val.base,
      floor: val.floor,
      fixed: val.fixed,
      special: val.special,
      expr,
      label,
      line: i + 1,
    });
  }

  const out = [];
  for (const [flagName, effects] of byFlag) {
    out.push({
      flag: flagName,
      name: humanName(flagName),
      category: category(flagName),
      effects,
    });
  }
  return out;
}

function parseValue(expr) {
  let m = expr.match(/^m_floor\((-?[\d.]+) \* shrineEffectMod\)$/);
  if (m) return { base: Number(m[1]), floor: true, fixed: false, special: null };
  m = expr.match(/^(-?[\d.]+) \* shrineEffectMod$/);
  if (m) return { base: Number(m[1]), floor: false, fixed: false, special: null };
  m = expr.match(/^(-?[\d.]+)$/);
  if (m) return { base: Number(m[1]), floor: false, fixed: true, special: null };
  return { base: null, floor: false, fixed: false, special: expr };
}

function extractConfig(shrines) {
  const lines = readText("Modules/ConfigOptions.lua").split(/\r?\n/);
  const out = [];
  const re =
    /\{ var = "(buff[^"]+)", type = "check", label = "([^"]+)", ifFlag = "Condition:([^"]+)", tooltip = "((?:[^"\\]|\\.)*)", apply = function/;
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(re);
    if (!m) continue;
    const flagName = m[1].replace(/^buff/, "").replace(/^./, (c) => c.toUpperCase());
    if (!shrines.some((s) => s.flag === flagName)) continue;
    out.push({
      configVar: m[1],
      flag: flagName,
      label: m[2],
      gate: `Condition:${m[3]}`,
      tooltip: unescapeLua(m[4]),
      line: i + 1,
    });
  }
  return out;
}

function extractUniqueItems() {
  const files = [
    ...fs
      .readdirSync(pobSrc("Data/Uniques"))
      .filter((f) => f.endsWith(".lua"))
      .map((f) => `Data/Uniques/${f}`),
    "Data/Viscera.lua",
  ];
  const out = [];
  for (const rel of files) {
    const text = readText(rel);
    for (const m of text.matchAll(/\[\[([\s\S]*?)\]\]/g)) {
      const block = m[1];
      if (!/shrine/i.test(block)) continue;
      const rows = block
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      if (rows.length < 2) continue;
      out.push({
        kind: rel === "Data/Viscera.lua" ? "Viscera" : "Unique",
        file: rel,
        name: rows[0],
        base: rows[1],
        shrineLines: rows.filter((l) => /shrine/i.test(l)),
      });
    }
  }
  return out;
}

function extractModIds() {
  const lines = readText("Data/ModItemExclusive.lua").split(/\r?\n/);
  const out = {};
  for (const line of lines) {
    const m = line.match(/^\s*\["([^"]+)"\]\s*=\s*\{\s*affix\s*=\s*"",\s*(.*)$/);
    if (!m) continue;
    const id = m[1];
    if (!/Shrine/.test(id) && !EXTRA_MOD_IDS.has(id)) continue;
    const text = [...m[2].matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((x) => unescapeLua(x[1]));
    out[id] = text;
  }
  return out;
}

function extractTree() {
  const text = readText("TreeData/3_30/tree.lua");
  const harmony = "Gain a random Shrine buff every 10 seconds";
  const small = "10% increased Effect of Shrine Buffs on you";
  const reminder = "(Random Shrine buffs have a base duration of 20 seconds)";
  const nodeBefore = (needle) => {
    const i = text.indexOf(needle);
    if (i < 0) return null;
    const pre = text.slice(0, i);
    const ids = [...pre.matchAll(/\[(\d+)\]\s*=\s*\{/g)];
    return ids.length ? Number(ids[ids.length - 1][1]) : null;
  };
  return {
    treeVersion: extractTreeVersion(),
    harmonyStat: harmony,
    harmonyNode: nodeBefore(harmony),
    smallStat: small,
    smallNode: nodeBefore(small),
    reminder,
    hasHarmony: text.includes(harmony),
    hasSmall: text.includes(small),
    hasReminder: text.includes(reminder),
    shrineLineCount: (text.match(/Shrine/g) || []).length,
  };
}

function skillBlock(text, id) {
  const start = text.indexOf(`skills["${id}"] = {`);
  if (start < 0) return null;
  const next = text.indexOf('\nskills["', start + 1);
  return text.slice(start, next < 0 ? undefined : next);
}

function parseSkillLevels(block) {
  const levels = {};
  for (const m of block.matchAll(/\[(\d+)\] = \{([^}]*)\}/g)) {
    const body = m[2];
    levels[m[1]] = {
      cooldown: num(/cooldown = ([\d.]+)/, body),
      storedUses: num(/storedUses = (\d+)/, body),
    };
  }
  return levels;
}

function extractSkills() {
  const text = readText("Data/Skills/other.lua");
  const create = skillBlock(text, "TriggeredSummonLesserShrine");
  const toad = skillBlock(text, "BloodShrineUniqueTriggeredExplodingToad");
  if (!create || !toad) throw new Error("Create Lesser Shrine / Explosive Toad block not found");
  return {
    createLesserShrine: {
      name: "Create Lesser Shrine",
      durationMs: num(/base_skill_effect_duration",\s*(\d+)/, create),
      chanceOnKill: num(/chance_to_cast_on_kill_%",\s*(\d+)/, create),
      levels: parseSkillLevels(create),
    },
    explosiveToad: {
      name: "Explosive Toad",
      radius: num(/active_skill_base_area_of_effect_radius",\s*([\d.]+)/, toad),
      levels: parseSkillLevels(toad),
      cannotBeSupported: /cannotBeSupported = true/.test(toad),
      fromItem: /fromItem = true/.test(toad),
    },
  };
}

function extractCrucible() {
  const lines = readText("Data/Crucible.lua").split(/\r?\n/);
  const line = lines.find((l) => l.includes("Diamond Shrine and Massive Shrine"));
  return {
    found: Boolean(line),
    line: line ? line.trim() : null,
    lineNumber: line ? lines.indexOf(line) + 1 : null,
    count: (readText("Data/Crucible.lua").match(/Diamond Shrine/g) || []).length,
  };
}

function extractVestigial() {
  const text = readText("Data/Vestigial.lua");
  const ids = [
    "DivergentShrineBuffEffectUniqueHelmetDexInt3",
    "DivergentHasBrutalShrineBuffUnique__1",
    "DivergentHasMassiveShrineBuffUnique__1",
  ];
  const out = {};
  for (const id of ids) {
    const re = new RegExp(`\\["${id}"\\]\\s*=\\s*\\{\\s*"([^"]+)"`);
    const m = text.match(re);
    out[id] = m ? m[1] : null;
  }
  const baseTypes = readText("Modules/Data.lua").match(/vestigialUniqueBaseTypes\s*=\s*\{([\s\S]*?)\}/);
  out.baseTypes = baseTypes
    ? [...baseTypes[1].matchAll(/(?:\[")?([A-Za-z ]+?)(?:")?\s*=\s*true/g)].map((x) => x[1])
    : [];
  return out;
}

function extractBugMarkers() {
  const lines = readText("Data/ModCache.lua").split(/\r?\n/);
  const pick = (needle) => lines.find((l) => l.includes(needle))?.trim() || null;
  const covetous = pick("Gain a random Shrine Buff for 15 seconds when you Blind a non-Blinded");
  const gullDuration = pick("50% increased Duration of Shrine Effects on you");
  return {
    covetousLine: covetous,
    covetousHasBlindedFlag: Boolean(covetous && covetous.includes("Condition:Blinded")),
    covetousHasRegularGate: Boolean(covetous && covetous.includes("CanHaveRegularShrines")),
    gullDurationLine: gullDuration,
    waxenPerLifeLine: pick("2% increased Effect of Shrine Buffs on you for each 5% of Life Reserved"),
    visceraLine: pick("Gain a random Shrine Buff for 4 seconds when you Kill a Rare or Unique Enemy"),
    toadTriggerLine: pick("10% chance to Trigger Explosive Toad when you kill an Enemy"),
  };
}

/* ------------------------------------------------------------------ compare */

function checkInvariants(live, add) {
  const c = live.counts;
  if (
    c.regular !== EXPECTED.counts.regular ||
    c.lesser !== EXPECTED.counts.lesser ||
    c.blood !== EXPECTED.counts.blood
  ) {
    add(
      "FAIL",
      "shrine counts changed",
      `live ${c.regular}/${c.lesser}/${c.blood}, expected ${EXPECTED.counts.regular}/${EXPECTED.counts.lesser}/${EXPECTED.counts.blood}; update README and EXPECTED`,
    );
  }

  const liveFlags = new Set(live.flags.map((f) => f.flag));
  const missingFlags = [...EXPECTED.flags].filter((f) => !liveFlags.has(f));
  const extraFlags = [...liveFlags].filter((f) => !EXPECTED.flags.has(f));
  if (missingFlags.length || extraFlags.length) {
    add(
      "FAIL",
      "shrine flag set changed",
      `missing [${missingFlags.join(", ")}] extra [${extraFlags.join(", ")}]; update README and EXPECTED`,
    );
  }

  const liveUniques = new Set(live.sources.uniques.map((x) => x.name));
  const missingUniques = [...EXPECTED.uniques].filter((x) => !liveUniques.has(x));
  const extraUniques = [...liveUniques].filter((x) => !EXPECTED.uniques.has(x));
  if (missingUniques.length || extraUniques.length) {
    add(
      "FAIL",
      "shrine unique-item set changed",
      `missing [${missingUniques.join(", ")}] extra [${extraUniques.join(", ")}]; update README and EXPECTED`,
    );
  }

  const liveViscera = new Set(live.sources.viscera.map((x) => x.name));
  const missingViscera = [...EXPECTED.viscera].filter((x) => !liveViscera.has(x));
  const extraViscera = [...liveViscera].filter((x) => !EXPECTED.viscera.has(x));
  if (missingViscera.length || extraViscera.length) {
    add(
      "FAIL",
      "shrine Viscera-item set changed",
      `missing [${missingViscera.join(", ")}] extra [${extraViscera.join(", ")}]; update README and EXPECTED`,
    );
  }

  const modCount = Object.keys(live.sources.modIds).length;
  if (modCount !== EXPECTED.modIdCount) {
    add("FAIL", "shrine mod-id count changed", `${modCount}, expected ${EXPECTED.modIdCount}; update README and EXPECTED`);
  }

  if (live.meta.maxResistCap !== EXPECTED.maxResistCap) {
    add("FAIL", "MaxResistCap changed", `${live.meta.maxResistCap}, expected ${EXPECTED.maxResistCap}`);
  }

  const t = live.sources.tree;
  if (
    t.harmonyNode !== EXPECTED.tree.harmonyNode ||
    t.smallNode !== EXPECTED.tree.smallNode ||
    t.shrineLineCount !== EXPECTED.tree.shrineLineCount
  ) {
    add(
      "FAIL",
      "Guardian tree markers changed",
      `Harmony ${t.harmonyNode} (expected ${EXPECTED.tree.harmonyNode}), small ${t.smallNode} (expected ${EXPECTED.tree.smallNode}), Shrine lines ${t.shrineLineCount} (expected ${EXPECTED.tree.shrineLineCount})`,
    );
  }

  const s = live.sources.skills;
  const got = {
    createDurationMs: s.createLesserShrine.durationMs,
    createChanceOnKill: s.createLesserShrine.chanceOnKill,
    createLevel1Cooldown: s.createLesserShrine.levels["1"]?.cooldown,
    createLevel20Cooldown: s.createLesserShrine.levels["20"]?.cooldown,
    toadRadius: s.explosiveToad.radius,
    toadCooldown: s.explosiveToad.levels["1"]?.cooldown,
    toadUses: s.explosiveToad.levels["1"]?.storedUses,
  };
  for (const [key, expected] of Object.entries(EXPECTED.skills)) {
    if (got[key] !== expected) {
      add("FAIL", `skill constant changed: ${key}`, `${got[key]}, expected ${expected}; update README and EXPECTED`);
    }
  }
}

function withoutVolatile(obj) {
  if (Array.isArray(obj)) return obj.map(withoutVolatile);
  if (obj && typeof obj === "object") {
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (["line", "lineNumber", "generatedAt", "pobSrc", "sourceHashes"].includes(k)) continue;
      out[k] = withoutVolatile(v);
    }
    return out;
  }
  return obj;
}

function jsonEq(a, b) {
  return JSON.stringify(withoutVolatile(a)) === JSON.stringify(withoutVolatile(b));
}

function loadSnapshot() {
  if (!fs.existsSync(DATA)) return null;
  return JSON.parse(fs.readFileSync(DATA, "utf8"));
}

function diffSection(name, live, snap) {
  if (jsonEq(live, snap)) return null;
  return `${name} changed (live vs tools/data/shrines.json)`;
}

function runChecks(verbose = true) {
  const result = { ok: true, warnings: 0, failures: 0, lines: [] };
  const add = (level, title, detail = "") => {
    if (level === "FAIL") result.failures++;
    if (level === "WARN") result.warnings++;
    result.lines.push({ level, title, detail });
    if (!verbose) return;
    const mark = level === "OK" ? "OK  " : level === "WARN" ? "WARN" : "FAIL";
    console.log(`[${mark}] ${title}${detail ? " — " + detail : ""}`);
  };

  if (verbose) {
    console.log(`\nShrine mechanics check — PoB tree ${extractTreeVersion()}`);
    console.log(`PoB source: ${POB_SRC}`);
    console.log(`Snapshot: ${fs.existsSync(DATA) ? DATA : "missing (run sync)"}\n`);
  }

  const snap = loadSnapshot();
  if (!snap) {
    add("FAIL", "tools/data/shrines.json missing", "run: node tools/shrine/shrine_check.mjs sync");
    result.ok = false;
    return result;
  }

  let live;
  try {
    live = extract();
  } catch (e) {
    add("FAIL", "cannot extract live PoB data", e.message);
    result.ok = false;
    return result;
  }

  checkInvariants(live, add);

  if (snap.snapshotVersion !== SNAPSHOT_VERSION) {
    add("FAIL", "snapshot schema changed", `snapshot v${snap.snapshotVersion}, tool v${SNAPSHOT_VERSION}; re-sync`);
  }

  // 1. Shrine flags / config / effects.
  const sections = [
    ["meta", live.meta, snap.meta],
    ["counts", live.counts, snap.counts],
    ["CalcSetup flags", live.flags, snap.flags],
    ["CalcPerform shrine effects", live.shrines, snap.shrines],
    ["ConfigOptions entries", live.config, snap.config],
  ];
  let sectionBad = 0;
  for (const [name, a, b] of sections) {
    const d = diffSection(name, a, b);
    if (d) {
      add("FAIL", d, "re-run sync only after reviewing the change");
      sectionBad++;
    }
  }
  if (!sectionBad) {
    add(
      "OK",
      "shrine flags / config / effects",
      `${live.counts.regular} regular + ${live.counts.lesser} lesser + ${live.counts.blood} blood = ${
        live.shrines.length
      }`,
    );
  }

  // 2. Item / skill / ascendancy sources.
  const sourceChecks = [
    ["unique items", live.sources.uniques, snap.sources.uniques],
    ["Viscera item", live.sources.viscera, snap.sources.viscera],
    ["ModItemExclusive ids", live.sources.modIds, snap.sources.modIds],
    ["Guardian tree markers", live.sources.tree, snap.sources.tree],
    ["item skills", live.sources.skills, snap.sources.skills],
    ["Crucible marker", live.sources.crucible, snap.sources.crucible],
    ["Vestigial mappings", live.sources.vestigial, snap.sources.vestigial],
  ];
  let sourceBad = 0;
  for (const [name, a, b] of sourceChecks) {
    const d = diffSection(name, a, b);
    if (d) {
      add("FAIL", d, "re-run sync only after reviewing the change");
      sourceBad++;
    }
  }
  if (!sourceBad) {
    add(
      "OK",
      "sources",
      `${live.sources.uniques.length} uniques + ${live.sources.viscera.length} Viscera + ${Object.keys(live.sources.modIds).length} mod ids + Guardian ${
        live.sources.tree.harmonyNode ?? "?"
      }/${live.sources.tree.smallNode ?? "?"}`,
    );
  }

  // 3. Known parser behaviour markers. If PoB fixes a bug, the docs are stale.
  const bugDiff = diffSection("known parser markers", live.bugMarkers, snap.bugMarkers);
  if (bugDiff) {
    add("WARN", bugDiff, "PoB parser/cache changed; re-read README.md and update the snapshot");
  } else {
    add("OK", "ModCache markers unchanged", "run `probe` for the live parse_item behaviour");
  }

  // 4. Source files changed without semantic change: warn, not fail.
  let changed = 0;
  for (const [rel, hash] of Object.entries(live.sourceHashes)) {
    if (!hash) {
      add("FAIL", `missing PoB source file: ${rel}`);
      changed++;
      continue;
    }
    if (snap.sourceHashes?.[rel] !== hash) changed++;
  }
  if (changed === 0) add("OK", "PoB source files unchanged", `${Object.keys(live.sourceHashes).length} files`);
  else add("WARN", "PoB source files changed", `${changed} file(s); re-run sync and re-read README.md`);

  // 5. Snapshot age.
  const days = (Date.now() - Date.parse(snap.generatedAt)) / 86400000;
  if (!Number.isFinite(days)) add("WARN", "snapshot date is invalid", snap.generatedAt);
  else if (days > 30) add("WARN", "snapshot is older than 30 days", `${days.toFixed(1)} days`);
  else add("OK", "snapshot age", `${days.toFixed(1)} days`);

  result.ok = result.failures === 0 && (!flag("strict") || result.warnings === 0);
  return result;
}

function check() {
  const result = runChecks(!flag("json"));
  if (flag("json")) console.log(JSON.stringify(result, null, 2));
  const failed = result.failures > 0 || (flag("strict") && result.warnings > 0);
  if (!flag("json")) {
    console.log(
      `\nResult: ${failed ? "FAIL" : "PASS"} (${result.failures} failures, ${result.warnings} warnings${
        flag("strict") ? ", strict" : ""
      })`,
    );
  }
  process.exit(failed ? 1 : 0);
}

/* ------------------------------------------------------------------ commands */

function sync() {
  const live = extract();
  fs.mkdirSync(path.dirname(DATA), { recursive: true });
  fs.writeFileSync(DATA, JSON.stringify(live, null, 2) + "\n", "utf8");
  console.log(`Wrote ${DATA}`);
  console.log(
    `Shrines: ${live.counts.regular} regular + ${live.counts.lesser} lesser + ${live.counts.blood} blood = ${
      live.shrines.length
    }`,
  );
  console.log(
    `Sources: ${live.sources.uniques.length} uniques + ${live.sources.viscera.length} Viscera + ${
      Object.keys(live.sources.modIds).length
    } mod ids`,
  );
  console.log(`PoB tree: ${live.meta.treeVersion}; max resist cap: ${live.meta.maxResistCap}%`);
  console.log("Now review tools/shrine/README.md for any changed wording or numbers.");
}

function snapOrLive() {
  return loadSnapshot() || extract();
}

function list() {
  const snap = snapOrLive();
  console.log(`\nPlayer shrines — PoB tree ${snap.meta.treeVersion} (${snap.shrines.length})`);
  for (const cat of ["regular", "lesser", "blood"]) {
    console.log(`\n${cat.toUpperCase()} (${snap.shrines.filter((s) => s.category === cat).length})`);
    for (const s of snap.shrines.filter((x) => x.category === cat)) {
      const fx = s.effects.map((e) => effectText(e)).join("; ");
      console.log(`  ${s.flag.padEnd(28)} ${fx}`);
    }
  }
  console.log("\nUse: show <name>; calc <name> --effect 155; sources");
}

function effectText(e) {
  if (e.base == null) return `${e.stat} ${e.mode} ${e.special ?? "special"}`;
  return `${e.stat} ${e.mode} ${e.base}${e.floor ? " (floor)" : ""}${e.fixed ? " (fixed)" : ""}`;
}

function findShrine(query) {
  const q = String(query).toLowerCase().replace(/\s+/g, " ");
  const snap = snapOrLive();
  return (
    snap.shrines.find((s) => s.flag.toLowerCase() === q) ||
    snap.shrines.find((s) => s.name.toLowerCase() === q) ||
    snap.shrines.find((s) => s.flag.toLowerCase().includes(q.replace(/[^a-z0-9]/g, ""))) ||
    snap.shrines.find((s) => s.name.toLowerCase().includes(q)) ||
    null
  );
}

function show(query) {
  const s = findShrine(query);
  if (!s) {
    console.error(`No shrine matches "${query}". Run: node tools/shrine/shrine_check.mjs list`);
    process.exit(2);
  }
  const snap = snapOrLive();
  const cfg = snap.config.find((c) => c.flag === s.flag);
  console.log(`\n${s.name} — ${s.flag} (${s.category})`);
  if (cfg) {
    console.log(`Config: ${cfg.label}`);
    console.log(`Gate: ${cfg.gate}`);
  }
  console.log("Effects:");
  for (const e of s.effects) console.log(`  ${effectText(e)}   [${e.expr}]`);
  const sources = sourcesForShrine(s, snap);
  if (sources.length) console.log(`Sources: ${sources.join("; ")}`);
  if (s.category === "regular") {
    console.log("Duration is NOT modelled by PoB; random sources do not roll automatically.");
  } else if (s.category === "lesser") {
    console.log("Lesser is suppressed by the regular version of the same shrine (CalcSetup.lua).");
  } else {
    console.log("Blood shrines come from Waxen Soul; Blood Shrine duration is not in PoB data.");
  }
}

function sourcesForShrine(s, snap) {
  const out = [];
  for (const it of snap.sources.uniques) {
    if (it.shrineLines.some((l) => l.toLowerCase().includes(s.name.toLowerCase()))) out.push(it.name);
  }
  for (const it of snap.sources.viscera) {
    if (s.category === "regular" && it.shrineLines.some((l) => /random Shrine Buff/i.test(l))) out.push(it.name);
  }
  if (s.category === "regular") {
    out.push("Guardian Harmony of Purpose");
    out.push("The Golden Charlatan / Runesmithing (random)");
  }
  if (s.category === "lesser") out.push("The Gull (random lesser)");
  if (s.category === "blood") out.push("Waxen Soul (random blood)");
  return [...new Set(out)];
}

function fmtRaw(raw) {
  const near = Math.abs(raw - Math.round(raw)) < 1e-9;
  if (near && Math.floor(raw) !== Math.round(raw)) return raw.toPrecision(17);
  return String(round2(raw));
}
function fmtMult(mult) {
  return Math.abs(mult - round2(mult)) < 1e-12 ? String(round2(mult)) : mult.toPrecision(17);
}

function calc(query) {
  const s = findShrine(query);
  if (!s) {
    console.error(`No shrine matches "${query}". Run: list`);
    process.exit(2);
  }
  const effect = Number(opt("effect", "0"));
  if (!Number.isFinite(effect) || effect < 0) {
    console.error("--effect expects a non-negative number");
    process.exit(2);
  }
  const mult = 1 + effect / 100;
  console.log(`\n${s.name} at E=${effect}% (multiplier ${fmtMult(mult)})`);
  for (const e of s.effects) {
    if (e.base == null) {
      console.log(`  ${e.stat} ${e.mode}: special (${e.special}) — not a numeric shrine value`);
      continue;
    }
    if (e.fixed) {
      console.log(`  ${e.stat} ${e.mode}: ${e.base} (fixed, not scaled)`);
      continue;
    }
    const raw = e.base * mult;
    const val = e.floor ? Math.floor(raw) : raw;
    console.log(
      `  ${e.stat} ${e.mode}: ${round2(val)}${e.floor ? ` (floor of ${fmtRaw(raw)})` : ""}   [${e.expr}]`,
    );
  }
}

function sources() {
  const snap = snapOrLive();
  console.log(`\nShrine sources — PoB tree ${snap.meta.treeVersion}\n`);
  console.log("Unique items:");
  for (const it of snap.sources.uniques) {
    console.log(`  ${it.name} (${it.base}, ${it.file})`);
    for (const l of it.shrineLines) console.log(`    - ${l}`);
  }
  console.log("\nViscera:");
  for (const it of snap.sources.viscera) {
    console.log(`  ${it.name} (${it.base})`);
    for (const l of it.shrineLines) console.log(`    - ${l}`);
  }
  console.log("\nAscendancy:");
  console.log(
    `  Guardian Harmony of Purpose: node ${snap.sources.tree.harmonyNode}; small node ${snap.sources.tree.smallNode}; 20 s reminder=${snap.sources.tree.hasReminder}`,
  );
  console.log("\nSkills:");
  const c = snap.sources.skills.createLesserShrine;
  const t = snap.sources.skills.explosiveToad;
  console.log(`  ${c.name}: duration ${c.durationMs} ms, chance on kill ${c.chanceOnKill}%`);
  for (const [lvl, l] of Object.entries(c.levels)) console.log(`    level ${lvl}: cooldown ${l.cooldown} s, uses ${l.storedUses}`);
  console.log(`  ${t.name}: radius ${t.radius}, cannotBeSupported=${t.cannotBeSupported}`);
  for (const [lvl, l] of Object.entries(t.levels)) console.log(`    level ${lvl}: cooldown ${l.cooldown} s, uses ${l.storedUses}`);
  console.log("\nLegacy / conditional:");
  console.log(`  Crucible: ${snap.sources.crucible.found ? snap.sources.crucible.line : "not found"}`);
  console.log(`  Runesmithing enchant: VillageAlternatingShrineBuff (Data/ModItemExclusive.lua)`);
  console.log(`  Vestigial: ${JSON.stringify(snap.sources.vestigial)}`);
}

/* ------------------------------------------------------------------ probe */

const PROBE_ITEMS = [
  {
    name: "The Gull",
    text: `Rarity: UNIQUE
The Gull
Raven Mask
--------
Trigger Level 1 Create Lesser Shrine when you Kill an Enemy
150% increased Evasion and Energy Shield
+45 to maximum Energy Shield
+80 to maximum Life
+30% to Cold Resistance
50% increased Effect of Shrine Buffs on you
50% increased Duration of Shrine Effects on you
--------`,
    expect: ["50% increased Duration of Shrine Effects on you"],
  },
  {
    name: "The Covetous Dark",
    text: `Rarity: UNIQUE
The Covetous Dark
Eye Gouger
--------
Grants 50 Life per Enemy Hit
--------
130% increased Physical Damage
Adds 45 to 62 Physical Damage
Blind Enemies on Hit
Blind you inflict is permanent
Gain a random Shrine Buff for 15 seconds when you Blind a
non-Blinded Rare or Unique Enemy
--------`,
    expect: [
      "Blind you inflict is permanent",
      "Gain a random Shrine Buff for 15 seconds when you Blind a",
      "non-Blinded Rare or Unique Enemy",
    ],
  },
  {
    name: "The Golden Charlatan",
    text: `Rarity: UNIQUE
The Golden Charlatan
Lion Sword
--------
+50 to Strength and Dexterity
+200 Intelligence Requirement
300% increased Physical Damage
16% increased Attack Speed
200% increased Critical Strike Chance
Critical Strikes with this Weapon do not deal extra Damage
Gain a random Shrine Buff for 30 seconds when you Kill a Rare or Unique Enemy
+1 to maximum Mana per 2 Intelligence
--------`,
    expect: [],
  },
  {
    name: "Greater Incarnation of Dread's Head",
    text: `Item Class: Viscera
Greater Incarnation of Dread's Head
Incarnation of Dread's Head
--------
Head
--------
Gain a random Shrine Buff for (1-4) seconds when you Kill a Rare or Unique Enemy
--------
Take this to the Wickerman in a town or hideout to attach it.`,
    expect: [],
  },
];

async function probe() {
  let connect;
  try {
    ({ connect } = await import("../lib/pobmcp.mjs"));
  } catch (e) {
    console.error(`Cannot import tools/lib/pobmcp.mjs: ${e.message}`);
    process.exit(2);
  }
  const pob = await connect();
  let bad = 0;
  try {
    for (const item of PROBE_ITEMS) {
      const raw = await pob.call("parse_item", { text: item.text });
      let parsed = null;
      const a = raw.indexOf("{");
      const b = raw.lastIndexOf("}");
      if (a >= 0 && b > a) {
        try {
          parsed = JSON.parse(raw.slice(a, b + 1));
        } catch {
          parsed = null;
        }
      }
      if (!parsed) {
        console.log(`WARN ${item.name}: parse_item returned non-JSON`);
        bad++;
        continue;
      }
      const unparsed = parsed.unparsed || [];
      const expected = item.expect || [];
      const missing = expected.filter((e) => !unparsed.includes(e));
      const extra = unparsed.filter((e) => !expected.includes(e));
      if (missing.length === 0 && extra.length === 0) {
        console.log(`OK   ${item.name}: unparsed = ${unparsed.length} (${expected.length ? "expected" : "clean"})`);
      } else {
        bad++;
        console.log(`WARN ${item.name}: unparsed changed`);
        if (missing.length) console.log(`     no longer unparsed: ${JSON.stringify(missing)}`);
        if (extra.length) console.log(`     newly unparsed: ${JSON.stringify(extra)}`);
      }
    }
  } finally {
    pob.close();
  }
  console.log(`\nProbe result: ${bad ? "WARN" : "PASS"}`);
  process.exit(bad ? 1 : 0);
}

/* ------------------------------------------------------------------ main */

function help() {
  console.log(`
shrine_check.mjs — shrine mechanics for PoE 3.30 (PoB source)

Usage:
  node tools/shrine/shrine_check.mjs check [--strict] [--json]
  node tools/shrine/shrine_check.mjs sync
  node tools/shrine/shrine_check.mjs list
  node tools/shrine/shrine_check.mjs show <name>
  node tools/shrine/shrine_check.mjs calc <name> --effect 155
  node tools/shrine/shrine_check.mjs sources
  node tools/shrine/shrine_check.mjs probe

check   compares live PoB data with tools/data/shrines.json.
        FAIL = mechanics changed; WARN = source files changed or snapshot old.
sync    rewrites the snapshot from the installed PoB source (review README after).
list    all 25 player shrines with modelled effects.
show    one shrine: config gate, effects, sources.
calc    effect values at a given total ShrineBuffEffect (E%).
sources all items / skills / ascendancy nodes that grant shrines.
probe   live parse_item check: The Gull duration, Covetous Dark, Golden Charlatan, Viscera.
`);
}

if (flag("help") || cmd === "help") {
  help();
  process.exit(0);
}
if (cmd === "check") check();
if (cmd === "sync") {
  sync();
  process.exit(0);
}
if (cmd === "list") {
  list();
  process.exit(0);
}
if (cmd === "sources") {
  sources();
  process.exit(0);
}
if (cmd === "probe") {
  await probe();
}
if (cmd === "show") {
  if (!positional.length) {
    console.error("show needs a shrine name");
    process.exit(2);
  }
  show(positional.join(" "));
  process.exit(0);
}
if (cmd === "calc") {
  if (!positional.length) {
    console.error("calc needs a shrine name");
    process.exit(2);
  }
  calc(positional.join(" "));
  process.exit(0);
}
help();
process.exit(2);
