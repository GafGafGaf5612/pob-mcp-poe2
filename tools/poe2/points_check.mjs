#!/usr/bin/env node
// PoE2 point-budget checker: XML + the generated tree snapshot, no PoB2.
//
//   node tools/poe2/points_check.mjs <build.xml> [--ceiling] [--quest-points N] [--extra N] [--json]
//
// Counting follows PoB2 `Classes/PassiveSpec.lua:992`; the budget and minimum
// level follow `Modules/Build.lua:1003-1011`:
//   usedMax     = 99 + questPoints + extra
//   common      = pointsUsed - min(weaponSet1, weaponSet2)
//   minLevel    = pointsUsed + 1 - questPoints - extra - min(weaponSet1, weaponSet2)
import process from "node:process";
import { TREE05 } from "../../build/data/tree05.generated.js";

const ASCENDANCY_MAX = 8;
const SECONDARY_ASCENDANCY_MAX = 8;

function fail(message) {
  throw new Error(message);
}

function attribute(xml, tag, name) {
  const match = xml.match(new RegExp(`<${tag}\\b[^>]*\\b${name}="([^"]*)"`));
  return match ? match[1] : null;
}

function nodeList(value) {
  const seen = new Set();
  const nodes = [];
  for (const part of (value ?? "").split(",")) {
    const id = Number(part.trim());
    if (!Number.isInteger(id) || id <= 0 || seen.has(id)) continue;
    seen.add(id);
    nodes.push(id);
  }
  return nodes;
}

function classFor(xml) {
  const classId = Number(attribute(xml, "Spec", "classInternalId") ?? attribute(xml, "Spec", "classId"));
  const ascendClassId = Number(attribute(xml, "Spec", "ascendClassId"));
  const secondaryRaw = attribute(xml, "Spec", "secondaryAscendClassId");
  const row = Object.values(TREE05.classes).find((entry) => entry.integerId === classId) ?? null;
  const pick = (index) =>
    Number.isInteger(index) && index > 0 ? (row?.ascendancies?.[index - 1] ?? null) : null;
  return {
    row,
    primary: pick(ascendClassId),
    secondary: secondaryRaw && secondaryRaw !== "nil" ? pick(Number(secondaryRaw)) : null,
  };
}

export function checkBuild(xml, { questPoints = 24, extra = 0, ceiling = false } = {}) {
  if (!Number.isInteger(questPoints) || questPoints < 0) fail(`quest points must be a non-negative integer, got ${questPoints}`);
  if (!Number.isInteger(extra) || extra < 0) fail(`extra points must be a non-negative integer, got ${extra}`);

  const levelRaw = attribute(xml, "Build", "level");
  if (levelRaw === null) fail("build xml has no <Build level>");
  const level = Number(levelRaw);
  if (!Number.isInteger(level) || level < 1 || level > 100) fail(`build level ${levelRaw} is not 1..100`);

  const specNodes = nodeList(attribute(xml, "Spec", "nodes"));
  const weaponSet1 = nodeList(attribute(xml, "WeaponSet1", "nodes"));
  const weaponSet2 = nodeList(attribute(xml, "WeaponSet2", "nodes"));
  const specSet = new Set(specNodes);
  const errors = [];
  const warnings = [];

  if (specNodes.length === 0) errors.push("spec has no allocated nodes");

  for (const id of weaponSet1) if (!specSet.has(id)) errors.push(`weapon set node ${id} is not allocated`);
  for (const id of weaponSet2) if (!specSet.has(id)) errors.push(`weapon set node ${id} is not allocated`);

  const { primary, secondary } = classFor(xml);
  let classStarts = 0;
  let ascendancyStarts = 0;
  let ascendancyPoints = 0;
  let secondaryAscendancyPoints = 0;
  let multipleChoiceOptions = 0;
  let sockets = 0;
  let pointsUsed = 0;
  let unknown = 0;

  for (const id of specNodes) {
    const node = TREE05.nodes[id];
    if (!node) {
      unknown++;
      errors.push(`unknown node ${id}`);
      continue;
    }
    if (node.isAscendancyStart) {
      ascendancyStarts++;
      continue;
    }
    if (node.classesStart) {
      classStarts++;
      continue;
    }
    if (node.ascendancyName) {
      if (node.isMultipleChoiceOption) {
        multipleChoiceOptions++;
        continue;
      }
      if (secondary && node.ascendancyName === secondary.name) {
        secondaryAscendancyPoints++;
      } else {
        if (primary && node.ascendancyName !== primary.name) {
          warnings.push(`ascendancy node ${id} is ${node.ascendancyName}, selected ${primary.name}`);
        }
        ascendancyPoints++;
      }
      continue;
    }
    if (node.isJewelSocket) sockets++;
    pointsUsed++;
  }

  const minWeaponSet = Math.min(weaponSet1.length, weaponSet2.length);
  const commonPoints = pointsUsed - minWeaponSet;
  const usedMax = 99 + questPoints + extra;
  const spare = usedMax - commonPoints;
  const minimumLevel = pointsUsed + 1 - questPoints - extra - minWeaponSet;

  if (commonPoints > usedMax) errors.push(`common points ${commonPoints} over budget ${usedMax}`);
  if (weaponSet1.length > questPoints) errors.push(`weapon set 1 has ${weaponSet1.length} points, quest budget ${questPoints}`);
  if (weaponSet2.length > questPoints) errors.push(`weapon set 2 has ${weaponSet2.length} points, quest budget ${questPoints}`);
  if (ascendancyPoints > ASCENDANCY_MAX) errors.push(`ascendancy points ${ascendancyPoints} over ${ASCENDANCY_MAX}`);
  if (secondaryAscendancyPoints > SECONDARY_ASCENDANCY_MAX) {
    errors.push(`secondary ascendancy points ${secondaryAscendancyPoints} over ${SECONDARY_ASCENDANCY_MAX}`);
  }
  if (level < minimumLevel) errors.push(`needs level ${minimumLevel}, build is ${level}`);

  if (ceiling) {
    if (level !== 100) errors.push(`ceiling needs level 100, build is ${level}`);
    if (spare !== 0) errors.push(`ceiling needs 0 spare, build has ${spare}`);
    if (ascendancyPoints !== ASCENDANCY_MAX) {
      errors.push(`ceiling needs ${ASCENDANCY_MAX} ascendancy points, build has ${ascendancyPoints}`);
    }
  }

  return {
    level,
    specNodes: specNodes.length,
    weaponSet1: weaponSet1.length,
    weaponSet2: weaponSet2.length,
    classStarts,
    ascendancyStarts,
    ascendancyPoints,
    secondaryAscendancyPoints,
    multipleChoiceOptions,
    sockets,
    pointsUsed,
    commonPoints,
    usedMax,
    spare,
    minimumLevel,
    ascendancyMax: ASCENDANCY_MAX,
    secondaryAscendancyMax: SECONDARY_ASCENDANCY_MAX,
    questPoints,
    extra,
    unknown,
    errors,
    warnings,
  };
}

function summary(report) {
  return (
    `level ${report.level}, points ${report.pointsUsed} ` +
    `(common ${report.commonPoints}/${report.usedMax}, spare ${report.spare}), ` +
    `weapon sets ${report.weaponSet1}/${report.weaponSet2} of ${report.questPoints}, ` +
    `asc ${report.ascendancyPoints}/${report.ascendancyMax}, ` +
    `secondary ${report.secondaryAscendancyPoints}/${report.secondaryAscendancyMax}, ` +
    `minimum level ${report.minimumLevel}`
  );
}

if (process.argv[1] && import.meta.url === new URL(`file:///${process.argv[1].replace(/\\/g, "/")}`).href) {
  const args = process.argv.slice(2);
  let json = false;
  let ceiling = false;
  let questPoints = 24;
  let extra = 0;
  let file = null;
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--json") json = true;
    else if (arg === "--ceiling") ceiling = true;
    else if (arg === "--quest-points" || arg === "--extra") {
      if (!args[i + 1]) fail(`${arg} requires a value`);
      const value = Number(args[++i]);
      if (!Number.isInteger(value) || value < 0) fail(`${arg} must be a non-negative integer`);
      if (arg === "--quest-points") questPoints = value;
      else extra = value;
    } else if (arg.startsWith("--")) fail(`unknown argument ${arg}`);
    else if (file) fail("only one build xml is accepted");
    else file = arg;
  }
  if (!file) fail("usage: points_check.mjs <build.xml> [--ceiling] [--json] [--quest-points N] [--extra N]");

  const fs = await import("node:fs");
  const report = checkBuild(fs.readFileSync(file, "utf8"), { questPoints, extra, ceiling });
  if (json) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(summary(report));
    for (const warning of report.warnings) console.log(`warning: ${warning}`);
    for (const error of report.errors) console.log(`error: ${error}`);
  }
  process.exit(report.errors.length > 0 ? 1 : 0);
}
