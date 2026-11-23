import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { PoBLuaApiClient } from "../../build/pobLuaBridge.js";

const root = process.cwd();
const logDir = resolve("builds/2026-11-23_poe2-port/logs");
mkdirSync(logDir, { recursive: true });
const logFile = join(logDir, "reference-generate.log");
const log = (message) => {
  console.log(message);
  appendFileSync(logFile, message + "\n");
};

const pob2Root =
  process.env.POB2_ROOT ||
  join(process.env.APPDATA ?? "", "Path of Building Community (PoE2)");
if (!existsSync(pob2Root)) {
  log(`SKIP: PoB2 install not found: ${pob2Root}`);
  process.exit(0);
}

const referenceDir = resolve("builds/2026-11-23_poe2-port/reference");
const sourcePath = join(referenceDir, "poe_api_response.json");
if (!existsSync(sourcePath)) {
  log(`SKIP: reference character missing: ${sourcePath}`);
  process.exit(0);
}
const character = JSON.parse(readFileSync(sourcePath, "utf8")).character;

const client = new PoBLuaApiClient({
  cwd: pob2Root,
  cmd: process.env.POB_CMD || "E:\\pob-mcp\\tools\\luajit\\luajit.exe",
  args: [resolve("lua/vanilla_stdio_bridge.lua")],
  env: { POB_GAME: "poe2", POB2_ROOT: pob2Root },
  timeoutMs: 180000,
});

try {
  await client.start();
  await client.newBuild();
  const imported = await client.importCharacterJson(character);
  writeFileSync(join(referenceDir, "reference.xml"), imported.xml, "utf8");
  log(`wrote reference.xml (${imported.xml.length} bytes)`);

  const set1 = imported.xml.match(/<WeaponSet1 nodes="([^"]*)"/)?.[1]?.split(",").filter(Boolean).length ?? 0;
  const set2 = imported.xml.match(/<WeaponSet2 nodes="([^"]*)"/)?.[1]?.split(",").filter(Boolean).length ?? 0;
  const specNodes = imported.xml.match(/<Spec [^>]*nodes="([^"]*)"/)?.[1]?.split(",").filter(Boolean).length ?? 0;

  await client.loadBuildXml(imported.xml, "reference");
  const info = await client.getBuildInfo();
  const tree = await client.getTree();
  const items = await client.getItems();
  const skills = await client.getSkills();
  const stats = await client.getStats([
    "Life",
    "Mana",
    "Spirit",
    "EnergyShield",
    "TotalEHP",
    "TotalDPS",
    "CombinedDPS",
    "DeflectChance",
    "EffectiveBlockChance",
  ]);

  const expected = {
    source: {
      level: character.level,
      class: character.class,
      league: character.league,
      commonPassives: character.passives?.hashes?.length ?? 0,
      weaponSet1: character.passives?.specialisations?.set1?.length ?? 0,
      weaponSet2: character.passives?.specialisations?.set2?.length ?? 0,
      equipment: character.equipment?.length ?? 0,
      gemTabs: (character.skills ?? []).reduce(
        (total, skill) => total + (Array.isArray(skill.gemTabs) ? skill.gemTabs.length : 0),
        0,
      ),
      jewels: character.jewels?.length ?? 0,
    },
    info,
    tree: {
      nodes: tree.nodes?.length ?? 0,
      specNodes,
      weaponSet1: set1,
      weaponSet2: set2,
      classId: tree.classId,
      ascendClassId: tree.ascendClassId,
      treeVersion: tree.treeVersion,
    },
    items: Array.isArray(items) ? items.length : 0,
    groups: skills.groups?.length ?? 0,
    stats,
  };
  writeFileSync(join(referenceDir, "reference.expected.json"), JSON.stringify(expected, null, 2), "utf8");
  log(`expected: ${JSON.stringify({ tree: expected.tree, items: expected.items, groups: expected.groups })}`);
  log("PASS reference fixture");
} catch (error) {
  log(`FAIL reference fixture: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await client.stop().catch(() => {});
}
