#!/usr/bin/env node
/*
 * pinnacle.mjs — PoE2 pinnacle encounters from the installed 0.5.5h client.
 *
 * Every number is derived, not copied:
 *   hp        = DefaultMonsterStats(areaLevel).life × LifeMultiplier / 100
 *   base hit  = DefaultMonsterStats(areaLevel).damage × DamageMultiplier / 100
 *   DPS (N s) = hp / N
 *
 * Encounters are selected by the client's own area-id conventions:
 * MapUberBoss_* (citadels and league arenas), *LeagueBoss, Abyss_Pinnacle,
 * BreachDomain_*, Sanctum_4 (Zarokh) and G3_10 (The Trialmaster).
 * Quest duplicates (*_Quest) are skipped.
 *
 * Not modelled, and printed as such:
 *   - boss skill damage (the tables carry a normal-monster hit only);
 *   - resistances and area/map modifiers;
 *   - endgame scaling for areas whose WorldAreas row is the campaign version
 *     (Trial of the Sekhemas level 22, Trial of Chaos level 38).
 *
 * Commands:
 *   node tools/poe2/pinnacle.mjs list
 *   node tools/poe2/pinnacle.mjs show "The Arbiter of Ash"
 *   node tools/poe2/pinnacle.mjs report "Jamanra, the Abomination" --dps 500000 --ehp 40000
 *   node tools/poe2/pinnacle.mjs check
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { loadTable } from "./client/decoded.mjs";
import { defaultMonsterStats } from "./data/monsters.mjs";

const DATA = fileURLToPath(new URL("../data/poe2-client/", import.meta.url));
const AREA_PATTERN = /^(MapUberBoss_|BreachDomain_|Abyss_Pinnacle$|.*LeagueBoss$|Sanctum_4$|G3_10$)/;
const QUEST_AREA = /_Quest$/;
/** Below this level a WorldAreas row is the campaign version of the encounter. */
export const CAMPAIGN_LEVEL = 65;

const nf = new Intl.NumberFormat("en-US");
const fmt = (value) => (value == null ? "—" : nf.format(Math.round(value)));
const norm = (value) =>
  String(value)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

const hp = (level, multiplier) => Math.round((defaultMonsterStats(level).life * multiplier) / 100);
const baseHit = (level, multiplier) =>
  Number(((defaultMonsterStats(level).damage * multiplier) / 100).toFixed(2));

/** All pinnacle encounters in the client tables. */
export function collectEncounters() {
  const areas = loadTable("WorldAreas");
  const varieties = loadTable("MonsterVarieties");
  const encounters = [];

  for (const area of areas) {
    if (!AREA_PATTERN.test(area.Id ?? "") || QUEST_AREA.test(area.Id ?? "")) continue;
    const level = Number(area.AreaLevel ?? 0);
    if (level < 1) continue;
    const base = defaultMonsterStats(level);

    for (const index of area.Bosses_MonsterVarietiesKeys ?? []) {
      const variety = varieties[index];
      if (!variety?.Name) continue;
      const lifeMultiplier = Number(variety.LifeMultiplier ?? 100);
      const damageMultiplier = Number(variety.DamageMultiplier ?? 100);
      encounters.push({
        name: variety.Name,
        varietyId: variety.Id,
        areaId: area.Id,
        areaName: area.Name,
        level,
        lifeMultiplier,
        damageMultiplier,
        hp: hp(level, lifeMultiplier),
        baseHit: baseHit(level, damageMultiplier),
        baseLife: base.life,
        baseDamage: base.damage,
        campaign: level < CAMPAIGN_LEVEL,
      });
    }
  }

  const unique = new Map();
  for (const encounter of encounters) {
    unique.set(`${encounter.name}|${encounter.areaId}`, encounter);
  }
  return [...unique.values()].sort((a, b) => b.hp - a.hp || a.name.localeCompare(b.name));
}

/** Highest-HP encounter for a name (case/punctuation-insensitive). */
export function findEncounter(query, encounters = collectEncounters()) {
  const key = norm(query);
  const matches = encounters.filter((encounter) => norm(encounter.name) === key);
  if (matches.length === 0) return null;
  return matches.sort((a, b) => b.hp - a.hp)[0];
}

const dpsFor = (hpValue, seconds) => hpValue / seconds;

export function describeEncounter(encounter) {
  const lines = [
    `=== ${encounter.name} ===`,
    `Area: ${encounter.areaId} (${encounter.areaName}), level ${encounter.level}`,
    `HP: ${fmt(encounter.hp)} = ${fmt(encounter.baseLife)} × ${encounter.lifeMultiplier}% (client DefaultMonsterStats × MonsterVarieties)`,
    "",
    `DPS for 60 s: ${fmt(dpsFor(encounter.hp, 60))}`,
    `DPS for 30 s: ${fmt(dpsFor(encounter.hp, 30))}`,
    `DPS for 15 s: ${fmt(dpsFor(encounter.hp, 15))}`,
    "",
    `Base hit model: ${fmt(encounter.baseHit)} = ${encounter.baseDamage.toFixed(2)} × ${encounter.damageMultiplier}%`,
    "This is a normal-monster hit, not a boss skill; skill damage is not in the client tables.",
  ];
  if (encounter.campaign) {
    lines.push(
      "",
      `WARNING: WorldAreas records level ${encounter.level} for this area, which is the campaign version. Endgame scaling is not in the table, so the HP and DPS above are campaign numbers, not pinnacle numbers.`,
    );
  }
  return lines.join("\n");
}

export function buildReport(encounter, dps = null, ehp = null) {
  const lines = [describeEncounter(encounter), "", "## Report", ""];
  lines.push("| Target | DPS needed |");
  lines.push("|---|---|");
  for (const seconds of [60, 30, 15]) {
    lines.push(`| Kill in ${seconds} s | ${fmt(dpsFor(encounter.hp, seconds))} |`);
  }
  if (dps != null) {
    const verdict =
      dps >= dpsFor(encounter.hp, 15)
        ? "15 s"
        : dps >= dpsFor(encounter.hp, 30)
          ? "30 s"
          : dps >= dpsFor(encounter.hp, 60)
            ? "60 s"
            : "slower than 60 s";
    lines.push("", `Build DPS: ${fmt(dps)} → ${verdict}`);
  }
  if (ehp != null) {
    lines.push(
      `Build EHP: ${fmt(ehp)} → ${(ehp / encounter.baseHit).toFixed(1)} base-model hits`,
    );
  }
  lines.push("", "Not modelled: boss skill damage, resistances, area/map modifiers.");
  return lines.join("\n");
}

/** Verifies the snapshot the tool reads and that every encounter derives a finite HP. */
export function checkPinnacleData() {
  const problems = [];
  const decoded = JSON.parse(fs.readFileSync(path.join(DATA, "decode-manifest.json"), "utf8"));
  const manifest = JSON.parse(fs.readFileSync(path.join(DATA, "manifest.json"), "utf8"));

  if (decoded.game !== "poe2") problems.push(`decode manifest game is ${decoded.game}`);
  if (decoded.clientIndexSha256 !== manifest.indexSha256) {
    problems.push("client index hash differs between decode-manifest.json and manifest.json");
  }
  for (const table of decoded.tables ?? []) {
    const file = path.join(DATA, "json", table.file);
    if (!fs.existsSync(file)) problems.push(`missing decoded table ${table.file}`);
  }

  const encounters = collectEncounters();
  if (encounters.length < 10) problems.push(`only ${encounters.length} encounters found`);
  for (const encounter of encounters) {
    if (!Number.isFinite(encounter.hp) || encounter.hp <= 0) {
      problems.push(`${encounter.name} (${encounter.areaId}) has HP ${encounter.hp}`);
    }
  }
  const names = new Set(encounters.map((encounter) => encounter.name));
  for (const required of ["The Arbiter of Ash", "Xesht, We That Are One", "Jamanra, the Abomination"]) {
    if (!names.has(required)) problems.push(`missing encounter ${required}`);
  }

  return {
    ok: problems.length === 0,
    problems,
    encounters: encounters.length,
    clientIndexSha256: decoded.clientIndexSha256,
    generatedAt: decoded.generatedAt,
  };
}

function parseArgs(argv) {
  const opts = {};
  const pos = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg.startsWith("--")) {
      const key = arg.slice(2);
      if (argv[i + 1] && !argv[i + 1].startsWith("--")) opts[key] = argv[++i];
      else opts[key] = true;
    } else {
      pos.push(arg);
    }
  }
  return { opts, pos };
}

function usage() {
  return [
    "Usage:",
    '  node tools/poe2/pinnacle.mjs list',
    '  node tools/poe2/pinnacle.mjs show "The Arbiter of Ash"',
    '  node tools/poe2/pinnacle.mjs report "Jamanra, the Abomination" --dps 500000 --ehp 40000',
    "  node tools/poe2/pinnacle.mjs check",
  ].join("\n");
}

function main() {
  const { opts, pos } = parseArgs(process.argv.slice(2));
  const command = pos[0] ?? "help";
  const encounters = collectEncounters();

  if (command === "list") {
    const pinnacle = encounters.filter((encounter) => !encounter.campaign);
    const campaign = encounters.filter((encounter) => encounter.campaign);
    const row = (encounter) =>
      [
        encounter.name,
        `${encounter.areaId} (${encounter.areaName})`,
        encounter.level,
        fmt(encounter.hp),
        fmt(dpsFor(encounter.hp, 60)),
      ].join(" | ");

    console.log("Pinnacle encounters (client 0.5.5h)");
    console.log("");
    console.log("Boss | Area | Level | HP | DPS 60 s");
    console.log("---|---|---|---|---");
    for (const encounter of pinnacle) console.log(row(encounter));

    if (campaign.length > 0) {
      console.log("");
      console.log("Campaign-level rows — endgame scaling is not in the client; these are NOT pinnacle numbers");
      console.log("");
      console.log("Boss | Area | Level | HP | DPS 60 s");
      console.log("---|---|---|---|---");
      for (const encounter of campaign) console.log(row(encounter));
    }
    return;
  }

  if (command === "show" || command === "report") {
    const query = pos.slice(1).join(" ");
    if (!query) {
      console.error(usage());
      process.exitCode = 2;
      return;
    }
    const encounter = findEncounter(query, encounters);
    if (!encounter) {
      console.error(`No pinnacle encounter named "${query}".`);
      const known = [...new Set(encounters.map((entry) => entry.name))].slice(0, 30);
      console.error(`Known: ${known.join(", ")}`);
      process.exitCode = 1;
      return;
    }
    if (command === "show") {
      console.log(describeEncounter(encounter));
      return;
    }
    const dps = opts.dps == null ? null : Number(opts.dps);
    const ehp = opts.ehp == null ? null : Number(opts.ehp);
    console.log(buildReport(encounter, dps, ehp));
    return;
  }

  if (command === "check") {
    const result = checkPinnacleData();
    if (result.ok) {
      console.log(
        `PASS pinnacle: ${result.encounters} encounters, client index ${result.clientIndexSha256.slice(0, 12)}…, decoded ${result.generatedAt}`,
      );
    } else {
      console.error("FAIL pinnacle:");
      for (const problem of result.problems) console.error(`- ${problem}`);
      process.exitCode = 1;
    }
    return;
  }

  console.log(usage());
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main();
}
