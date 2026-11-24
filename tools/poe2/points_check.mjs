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
//
// PoE2 0.5 has no secondary ascendancies (`secondaryAscendNameMap` is never
// built), so every ascendancy node counts as primary; the attribute is ignored
// with a warning, exactly as PoB2 ignores it.
import process from "node:process";
import { pathToFileURL } from "node:url";

let TREE05;
try {
  ({ TREE05 } = await import("../../build/data/tree05.generated.js"));
} catch (error) {
  throw new Error(`tree snapshot not built (${error.code ?? error.message}); run: npm run build`);
}

const ASCENDANCY_MAX = 8;
const SECONDARY_ASCENDANCY_MAX = 8;

function fail(message) {
  throw new Error(message);
}

function attribute(block, tag, name) {
  const match = block.match(new RegExp(`<${tag}\\b[^>]*\\b${name}="([^"]*)"`));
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

// PoB2 saves every loadout as a <Spec> and loads <Tree activeSpec> (1-based).
function selectSpec(xml) {
  const tree = xml.match(/<Tree\b[^>]*>([\s\S]*?)<\/Tree>/);
  const body = tree ? tree[1] : xml;
  const active = tree ? Number(xml.match(/<Tree\b[^>]*\bactiveSpec="(\d+)"/)?.[1] ?? 1) : 1;
  const specs = [];
  for (const match of body.matchAll(/<Spec\b[^>]*?(?:\/>|>[\s\S]*?<\/Spec>)/g)) specs.push(match[0]);
  return { spec: specs[active - 1] ?? specs[0] ?? null, count: specs.length, active };
}

export function checkBuild(xml, { questPoints = 24, extra = 0, ceiling = false } = {}) {
  if (!Number.isInteger(questPoints) || questPoints < 0) fail(`quest points must be a non-negative integer, got ${questPoints}`);
  if (!Number.isInteger(extra) || extra < 0) fail(`extra points must be a non-negative integer, got ${extra}`);

  const levelRaw = attribute(xml, "Build", "level");
  if (levelRaw === null) fail("build xml has no <Build level>");
  const level = Number(levelRaw);
  if (!Number.isInteger(level) || level < 1 || level > 100) fail(`build level ${levelRaw} is not 1..100`);

  const { spec, count: specCount, active: activeSpec } = selectSpec(xml);
  const errors = [];
  const warnings = [];
  if (!spec) errors.push("build xml has no <Spec>");

  const specNodes = spec ? nodeList(attribute(spec, "Spec", "nodes")) : [];
  const weaponSet1Raw = spec ? nodeList(attribute(spec, "WeaponSet1", "nodes")) : [];
  const weaponSet2Raw = spec ? nodeList(attribute(spec, "WeaponSet2", "nodes")) : [];
  const specSet = new Set(specNodes);
  if (specNodes.length === 0) errors.push("spec has no allocated nodes");

  for (const id of new Set([...weaponSet1Raw, ...weaponSet2Raw])) {
    if (!specSet.has(id)) errors.push(`weapon set node ${id} is not allocated`);
  }
  const weaponSet1 = weaponSet1Raw.filter((id) => specSet.has(id));
  const weaponSet2 = weaponSet2Raw.filter((id) => specSet.has(id));

  const classIdRaw = spec ? attribute(spec, "Spec", "classInternalId") ?? attribute(spec, "Spec", "classId") : null;
  const classRow =
    classIdRaw !== null
      ? Object.values(TREE05.classes).find((entry) => entry.integerId === Number(classIdRaw)) ?? null
      : null;
  if (!classRow) errors.push(`class ${classIdRaw ?? "(missing)"} not found in the tree snapshot`);
  const ascendClassId = spec ? Number(attribute(spec, "Spec", "ascendClassId")) : NaN;
  const primary = Number.isInteger(ascendClassId) && ascendClassId > 0
    ? classRow?.ascendancies?.[ascendClassId - 1] ?? null
    : null;

  const secondaryRaw = spec ? attribute(spec, "Spec", "secondaryAscendClassId") : null;
  if (secondaryRaw && secondaryRaw !== "nil") {
    warnings.push("secondaryAscendClassId is set but PoE2 0.5 has no secondary ascendancies; counted as primary (PoB2 does the same)");
  }

  let classStarts = 0;
  let ascendancyStarts = 0;
  let ascendancyPoints = 0;
  let multipleChoiceOptions = 0;
  let sockets = 0;
  let pointsUsed = 0;
  let freeNodes = 0;
  let unknown = 0;

  for (const id of specNodes) {
    const node = TREE05.nodes[id];
    if (!node) {
      unknown++;
      errors.push(`unknown node ${id}`);
      continue;
    }
    if (node.isFreeAllocate) {
      freeNodes++;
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
      if (primary && node.ascendancyName !== primary.name) {
        warnings.push(`ascendancy node ${id} is ${node.ascendancyName}, selected ${primary.name}`);
      }
      ascendancyPoints++;
      continue;
    }
    if (node.isJewelSocket) sockets++;
    pointsUsed++;
  }

  const minWeaponSet = Math.min(weaponSet1.length, weaponSet2.length);
  const commonPoints = pointsUsed - minWeaponSet;
  const usedMax = 99 + questPoints + extra;
  const spare = usedMax - commonPoints;
  const minimumLevel = Math.max(1, pointsUsed + 1 - questPoints - extra - minWeaponSet);

  if (commonPoints > usedMax) errors.push(`common points ${commonPoints} over budget ${usedMax}`);
  if (weaponSet1.length > questPoints) errors.push(`weapon set 1 has ${weaponSet1.length} points, quest budget ${questPoints}`);
  if (weaponSet2.length > questPoints) errors.push(`weapon set 2 has ${weaponSet2.length} points, quest budget ${questPoints}`);
  if (ascendancyPoints > ASCENDANCY_MAX) errors.push(`ascendancy points ${ascendancyPoints} over ${ASCENDANCY_MAX}`);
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
    activeSpec,
    specCount,
    specNodes: specNodes.length,
    weaponSet1: weaponSet1.length,
    weaponSet2: weaponSet2.length,
    classStarts,
    ascendancyStarts,
    ascendancyPoints,
    secondaryAscendancyPoints: 0,
    multipleChoiceOptions,
    freeNodes,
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
    errors: [...new Set(errors)],
    warnings: [...new Set(warnings)],
  };
}

function summary(report) {
  return (
    `spec ${report.activeSpec}/${report.specCount}, level ${report.level}, points ${report.pointsUsed} ` +
    `(common ${report.commonPoints}/${report.usedMax}, spare ${report.spare}), ` +
    `weapon sets ${report.weaponSet1}/${report.weaponSet2} of ${report.questPoints}, ` +
    `asc ${report.ascendancyPoints}/${report.ascendancyMax}, ` +
    `secondary ${report.secondaryAscendancyPoints}/${report.secondaryAscendancyMax}, ` +
    `minimum level ${report.minimumLevel}`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  let json = false;
  let ceiling = false;
  let questPoints = 24;
  let extra = 0;
  let file = null;
  try {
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
  } catch (error) {
    if (json) console.log(JSON.stringify({ errors: [error.message] }, null, 2));
    else console.error(`error: ${error.message}`);
    process.exit(2);
  }
}
