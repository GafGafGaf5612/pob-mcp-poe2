import fs from "fs/promises";
import zlib from "node:zlib";
import { wrapHandler } from "../utils/errorHandling.js";
import { resolveBuildFile, sanitizeBuildName } from "../utils/pathSanitizer.js";
import type {
  PoBLuaApiClient,
  Pob2AttributeNodeResult,
  Pob2Breakdown,
  Pob2CalcsRows,
  Pob2CompareList,
  Pob2ItemDb,
  Pob2LoadoutList,
  Pob2MinionOptions,
  Pob2Party,
  Pob2PowerReport,
  Pob2PowerStatEntry,
  Pob2Runes,
  Pob2SetList,
  Pob2TreeVersions,
  Pob2UndoStatus,
} from "../pobLuaBridge.js";

export interface Pob2HandlerContext {
  pobDirectory: string;
  luaEnabled: boolean;
  getLuaClient: () => PoBLuaApiClient | null;
  ensureLuaClient: () => Promise<void>;
}

export interface Pob2BuildsContext {
  pobDirectory: string;
  buildService: { listBuilds(): Promise<string[]> };
}

const client = async (context: Pob2HandlerContext): Promise<PoBLuaApiClient> => {
  await context.ensureLuaClient();
  const lua = context.getLuaClient();
  if (!lua) throw new Error("Lua client not initialized");
  return lua;
};

const fmt = (value: number | undefined | null): string => {
  if (value === undefined || value === null || Number.isNaN(value)) return "n/a";
  if (Math.abs(value) >= 1000) return Math.round(value).toLocaleString("en-US");
  if (Math.abs(value) >= 10) return value.toFixed(1);
  return value.toFixed(2);
};

const setListText = (result: Pob2SetList): string => {
  const label = result.label ?? result.kind;
  if (!result.sets || result.sets.length === 0) {
    return `No ${result.kind} sets found. Load a build first.`;
  }
  const lines = [`=== ${label} sets (${result.sets.length}) ===`];
  for (const set of result.sets) {
    lines.push(`${set.active ? "*" : " "} [${set.id}] ${set.title}`);
  }
  lines.push("", `Active: ${result.activeId ?? "?"}. Use action="select" with id to switch.`);
  return lines.join("\n");
};

const loadoutText = (result: Pob2LoadoutList): string => {
  if (!result.loadouts || result.loadouts.length === 0) {
    return "No loadouts. A loadout is a spec plus matching item/skill/config sets; create one with action=\"create\".";
  }
  const lines = [`=== Loadouts (${result.loadouts.length}) ===`];
  for (const loadout of result.loadouts) {
    const ids = [loadout.specId, loadout.itemSetId, loadout.skillSetId, loadout.configSetId]
      .map((id) => id ?? "?")
      .join("/");
    lines.push(`${loadout.active ? "*" : " "} ${loadout.name}  (spec/item/skill/config: ${ids})`);
  }
  return lines.join("\n");
};

const minionText = (result: Pob2MinionOptions): string => {
  const lines: string[] = [];
  lines.push(`Main skill: ${result.activeSkill ?? "none"} (group ${result.groupIndex ?? "?"})`);
  if (result.minionList.length === 0) {
    lines.push("No minion choices: the main skill does not summon a minion.");
    return lines.join("\n");
  }
  lines.push("", "Minions:");
  for (const minion of result.minionList) {
    const marker = result.current.minionId === minion.id ? "*" : " ";
    lines.push(`${marker} ${minion.name} (${minion.id})${minion.hasItemSet ? " — uses an item set" : ""}`);
  }
  if (result.minionSkills.length > 0) {
    lines.push("", "Minion skills:");
    for (const skill of result.minionSkills) {
      const marker = result.current.skillIndex === skill.index ? "*" : " ";
      lines.push(`${marker} [${skill.index}] ${skill.name}`);
    }
  }
  if (result.statSets.length > 0) {
    lines.push("", "Stat sets:");
    for (const stat of result.statSets) {
      const marker = result.current.statSetIndex === stat.index ? "*" : " ";
      lines.push(`${marker} [${stat.index}] ${stat.label}`);
    }
  }
  if (result.itemSets.length > 0) {
    lines.push("", "Item sets available to the minion:");
    for (const set of result.itemSets) {
      const marker = result.current.itemSetId === set.id ? "*" : " ";
      lines.push(`${marker} [${set.id}] ${set.title}`);
    }
  }
  lines.push("", `Minion Combined DPS: ${fmt(result.minionCombinedDPS)}`);
  return lines.join("\n");
};

const powerText = (result: Pob2PowerReport): string => {
  const lines = [
    `Power report: ${result.label}${result.stat ? ` (${result.stat})` : ""}`,
    `Nodes: ${result.returned} of ${result.total}; calculated in ${result.ms.toFixed(0)} ms`,
    "",
    "  power      path/point  dist  allocated  node",
  ];
  for (const node of result.nodes) {
    lines.push(
      `  ${fmt(node.power).padStart(8)}  ${fmt(node.pathPower).padStart(10)}  ${String(node.pathDist).padStart(4)}  ${node.allocated ? "yes" : "no "}        ${node.name ?? node.id} (${node.id})`,
    );
  }
  return lines.join("\n");
};

const breakdownListText = (result: Pob2Breakdown): string => {
  if (!result.keys || result.keys.length === 0) return `No ${result.actor} breakdown keys.`;
  const lines = [`=== ${result.actor} breakdown (${result.count} keys) ===`];
  for (const key of result.keys) {
    const extras = [key.lines ? `${key.lines} line(s)` : "", key.radius ? "radius" : "", key.hasTable ? "table" : ""]
      .filter(Boolean)
      .join(", ");
    lines.push(`- ${key.key}${extras ? ` (${extras})` : ""}`);
  }
  return lines.join("\n");
};

const breakdownText = (result: Pob2Breakdown): string => {
  const lines = [`=== ${result.actor} breakdown: ${result.key} ===`];
  for (const line of result.lines ?? []) lines.push(line);
  for (const table of result.tables ?? []) {
    lines.push("", table.label ? `${table.label}:` : `${table.kind}:`);
    lines.push(table.columns.map((column) => column.label).join(" | "));
    for (const row of table.rows) {
      lines.push(table.columns.map((column) => String(row[column.key] ?? "")).join(" | "));
    }
    if (table.footer) lines.push(table.footer);
  }
  if (result.radius) lines.push("", "This breakdown also draws a radius guide.");
  if (result.hasModList) lines.push("", "This breakdown has a modifier list (not expanded here).");
  return lines.join("\n");
};

const compareListText = (result: Pob2CompareList): string => {
  if (!result.entries || result.entries.length === 0) {
    return "No comparison builds. Import one with action=\"import_xml\" (build_name) or \"import_code\".";
  }
  const lines = [`=== Comparison builds (${result.entries.length}) ===`];
  for (const entry of result.entries) {
    const stats = [entry.combinedDPS !== undefined ? `Combined DPS ${fmt(entry.combinedDPS)}` : "", entry.totalEHP !== undefined ? `EHP ${fmt(entry.totalEHP)}` : ""]
      .filter(Boolean)
      .join(", ");
    lines.push(`${entry.index === result.activeIndex ? "*" : " "} [${entry.index}] ${entry.label}${stats ? ` — ${stats}` : ""}`);
  }
  return lines.join("\n");
};

const compareSummaryText = (result: Record<string, unknown>): string => {
  const lines = [`=== ${String(result.label ?? "Comparison")} ===`];
  const stats = (result.stats as Array<{ key: string; primary?: number; compare?: number; delta: number }>) ?? [];
  lines.push("", "stat                 primary        compare        delta");
  for (const stat of stats) {
    lines.push(`${stat.key.padEnd(20)} ${fmt(stat.primary).padStart(10)} ${fmt(stat.compare).padStart(14)} ${fmt(stat.delta).padStart(12)}`);
  }
  const tree = result.tree as { added: number[]; removed: number[]; primaryNodes: number; compareNodes: number } | undefined;
  if (tree) {
    lines.push("", `Tree: primary ${tree.primaryNodes} nodes, compare ${tree.compareNodes}; +${tree.added.length} / -${tree.removed.length}`);
    if (tree.added.length) lines.push(`  added: ${tree.added.slice(0, 20).join(", ")}${tree.added.length > 20 ? " …" : ""}`);
    if (tree.removed.length) lines.push(`  removed: ${tree.removed.slice(0, 20).join(", ")}${tree.removed.length > 20 ? " …" : ""}`);
  }
  const items = (result.items as Array<{ slot: string; primary: string; compare: string }>) ?? [];
  if (items.length) {
    lines.push("", "Items that differ:");
    for (const item of items) lines.push(`  ${item.slot}: ${item.primary || "(empty)"} → ${item.compare || "(empty)"}`);
  }
  return lines.join("\n");
};

const compareConfigText = (result: Record<string, unknown>): string => {
  const changes = (result.changes as Array<{ key: string; label: string; primary: unknown; compare: unknown }>) ?? [];
  if (changes.length === 0) return `Config is identical to "${String(result.label ?? "comparison")}".`;
  const lines = [`=== Config differences vs ${String(result.label ?? "comparison")} (${changes.length}) ===`];
  for (const change of changes) {
    lines.push(`${change.label} (${change.key}): ${String(change.primary)} → ${String(change.compare)}`);
  }
  return lines.join("\n");
};

export async function handlePob2Sets(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 sets", async () => {
    const lua = await client(context);
    const result = await lua.setManage({
      kind: args.kind,
      action: args.action ?? "list",
      id: args.id,
      name: args.name,
      copyFrom: args.copy_from,
      activate: args.activate,
    });
    return { content: [{ type: "text" as const, text: setListText(result) }] };
  });
}

export async function handlePob2Loadouts(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 loadouts", async () => {
    const lua = await client(context);
    const result = await lua.loadoutManage({
      action: args.action ?? "list",
      name: args.name,
      copyFrom: args.copy_from,
      nextName: args.next_name,
      fromIndex: args.from,
      toIndex: args.to,
      specId: args.spec_id,
      itemSetId: args.item_set_id,
      skillSetId: args.skill_set_id,
      configSetId: args.config_set_id,
    });
    return { content: [{ type: "text" as const, text: loadoutText(result) }] };
  });
}

export async function handlePob2Minions(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 minions", async () => {
    const lua = await client(context);
    const action = String(args.action ?? "options");
    const result = action === "options"
      ? await lua.minionOptions()
      : await lua.minionManage({
          action,
          minionId: args.minion_id,
          skillIndex: args.skill_index,
          statSetIndex: args.stat_set_index,
          itemSetId: args.item_set_id,
          itemText: args.item_text,
          slot: args.slot,
        });
    return { content: [{ type: "text" as const, text: minionText(result) }] };
  });
}

export async function handlePob2PowerReport(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 power report", async () => {
    const lua = await client(context);
    const action = String(args.action ?? "report");
    const result = await lua.powerReport({
      action,
      stat: args.stat,
      label: args.label,
      limit: args.limit,
    });
    if ("stats" in result) {
      const stats = result.stats as Pob2PowerStatEntry[];
      const lines = [`=== Power report stats (${stats.length}) ===`];
      for (const stat of stats) {
        const flags = [stat.combinedOffDef ? "offence/defence" : "", stat.ignoreForNodes ? "not for nodes" : ""]
          .filter(Boolean)
          .join(", ");
        lines.push(`- ${stat.label}${stat.stat ? ` (${stat.stat})` : ""}${flags ? ` [${flags}]` : ""}`);
      }
      return { content: [{ type: "text" as const, text: lines.join("\n") }] };
    }
    return { content: [{ type: "text" as const, text: powerText(result as Pob2PowerReport) }] };
  });
}

export async function handlePob2Breakdown(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 breakdown", async () => {
    const lua = await client(context);
    const action = String(args.action ?? "list");
    const result = await lua.breakdown({
      action,
      key: args.key,
      actor: args.actor ?? "player",
    });
    const text = action === "list" ? breakdownListText(result) : breakdownText(result);
    return { content: [{ type: "text" as const, text }] };
  });
}

export async function handlePob2Compare(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 compare", async () => {
    const lua = await client(context);
    const action = String(args.action ?? "list");
    const params: Record<string, unknown> = {
      action,
      label: args.label,
      index: args.index,
      slot: args.slot,
      andUse: args.and_use,
      stat: args.stat,
      limit: args.limit,
    };

    if (action === "import_xml") {
      const buildName = args.build_name;
      if (typeof buildName !== "string" || buildName.trim() === "") {
        throw new Error("import_xml requires build_name (a file under POB_DIRECTORY) or use import_code");
      }
      const file = resolveBuildFile(buildName, context.pobDirectory);
      params.xml = await fs.readFile(file, "utf-8");
      if (!params.label) params.label = buildName.replace(/\.xml$/i, "").split(/[/\\]/).pop();
    }
    if (action === "import_code") {
      if (typeof args.code !== "string" || args.code.trim() === "") {
        throw new Error("import_code requires code");
      }
      params.code = args.code;
    }

    const result = await lua.compareManage(params);
    let text: string;
    if (action === "summary") text = compareSummaryText(result);
    else if (action === "config_diff") text = compareConfigText(result);
    else if (action === "power_report") text = powerText(result as unknown as Pob2PowerReport);
    else if (action === "items") {
      const items = (result.items as Array<{ slot: string; primary: string; compare: string }>) ?? [];
      text = items.length === 0
        ? "Items are identical."
        : ["=== Item differences ===", ...items.map((item) => `${item.slot}: ${item.primary || "(empty)"} → ${item.compare || "(empty)"}`)].join("\n");
    } else if (action === "skills") {
      const groups = (result.groups as Array<{ index: number; primary: string; compare: string; primarySlot?: string; compareSlot?: string }>) ?? [];
      text = groups.length === 0
        ? "Skill groups are identical."
        : ["=== Skill differences ===", ...groups.map((group) => `#${group.index} (${group.primarySlot ?? "-"} → ${group.compareSlot ?? "-"}): ${group.primary || "(empty)"} → ${group.compare || "(empty)"}`)].join("\n");
    } else if (action === "list" || action === "select" || action === "remove" || action === "clear" || action === "import_xml" || action === "import_code") {
      text = compareListText(result as unknown as Pob2CompareList);
    } else {
      text = `Done. ${String(result.count ?? 0)} comparison build(s).`;
    }
    return { content: [{ type: "text" as const, text }] };
  });
}

export async function handleExportShareCode(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("export share code", async () => {
    const lua = await client(context);
    const xml = await lua.exportBuildXml();
    if (!xml) throw new Error("PoB2 returned no build XML");
    const code = zlib.deflateSync(Buffer.from(xml, "utf8")).toString("base64url");
    let saved = "";
    if (typeof args.output_name === "string" && args.output_name.trim() !== "") {
      const file = sanitizeBuildName(String(args.output_name), context.pobDirectory);
      await fs.writeFile(file, code, "utf-8");
      saved = `\nSaved: ${file}`;
    }
    const text = [
      `Share code (${code.length} chars, ${xml.length} XML bytes):`,
      "",
      code,
      saved,
    ].join("\n");
    return { content: [{ type: "text" as const, text }] };
  });
}

export async function handleImportCharacter(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("import character", async () => {
    const lua = await client(context);
    let raw: string;
    if (typeof args.character_json === "string") {
      raw = args.character_json;
    } else if (args.character_json && typeof args.character_json === "object") {
      raw = JSON.stringify(args.character_json);
    } else if (typeof args.character_path === "string" && args.character_path.trim() !== "") {
      const file = sanitizeBuildName(String(args.character_path), context.pobDirectory);
      raw = await fs.readFile(file, "utf-8");
    } else {
      throw new Error("import_character requires character_json (object/string) or character_path");
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (error) {
      throw new Error(`character JSON is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
    }
    const character = (parsed as { character?: unknown })?.character ?? parsed;
    const { xml } = await lua.importCharacterJson(character);
    const label = typeof args.label === "string" && args.label.trim() !== "" ? args.label : "Imported character";
    await lua.loadBuildXml(xml, label);
    let saved = "";
    if (typeof args.build_name === "string" && args.build_name.trim() !== "") {
      const destination = resolveBuildFile(String(args.build_name), context.pobDirectory);
      const result = await lua.saveBuild(destination, true);
      saved = `\nSaved: ${result.path} (${result.size} bytes)`;
    }
    return {
      content: [{
        type: "text" as const,
        text: `Imported character as "${label}" (${xml.length} XML bytes).${saved}\nUse lua_get_build_info / get_skill_setup to inspect it.`,
      }],
    };
  });
}

export async function handlePob2Calcs(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 calcs", async () => {
    const lua = await client(context);
    const result = await lua.calcsRows({ rows: args.rows, sections: args.sections });
    const lines = [`=== Calcs rows (${result.count}) ===`];
    for (const row of result.rows) {
      const value = fmt(row.display);
      lines.push(`${row.label.padEnd(28)} ${value.padStart(14)}  [${row.stat}]`);
    }
    if (result.sections.length > 0) {
      lines.push("", `Sections: ${result.sections.map((section) => section.label).join(", ")}`);
    }
    return { content: [{ type: "text" as const, text: lines.join("\n") }] };
  });
}

export async function handlePob2ItemDb(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 item db", async () => {
    const lua = await client(context);
    const result: Pob2ItemDb = await lua.itemDb({
      action: args.action,
      name: args.name,
      source: args.source,
      query: args.query,
      slot: args.slot,
      limit: args.limit,
      include_raw: args.include_raw,
    });
    if (result.action === "add") {
      return { content: [{ type: "text" as const, text: `Added ${String(result.name ?? "?")} to ${String(result.slot ?? "the item list")}.\n${String(result.raw ?? "")}` }] };
    }
    if (result.returned === 0) {
      return { content: [{ type: "text" as const, text: `No items matched in PoB2's local item DB (${result.total} scanned candidates).` }] };
    }
    const lines = [`=== PoB2 item DB: ${result.returned} of ${result.total} ===`];
    for (const item of result.items ?? []) {
      const req = [item.level ? `level ${item.level}` : "", item.str ? `str ${item.str}` : "", item.dex ? `dex ${item.dex}` : "", item.int ? `int ${item.int}` : ""]
        .filter(Boolean)
        .join(", ");
      lines.push(`- [${item.source}] ${item.name}${item.baseName && item.baseName !== item.name ? ` — ${item.baseName}` : ""}${req ? ` (${req})` : ""}`);
      if (item.raw) lines.push("  " + item.raw.split("\n").slice(0, 4).join("\n  "));
    }
    return { content: [{ type: "text" as const, text: lines.join("\n") }] };
  });
}

export async function handlePob2AttributeNode(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 attribute node", async () => {
    const lua = await client(context);
    const stats: Record<string, number> = { strength: 1, dexterity: 2, intelligence: 3 };
    const raw = String(args.attribute ?? "").toLowerCase();
    const index = raw ? stats[raw] : (args.attribute_index === undefined ? undefined : Number(args.attribute_index));
    const result: Pob2AttributeNodeResult = await lua.switchAttributeNode({
      nodeId: args.node_id === undefined ? undefined : Number(args.node_id),
      attributeIndex: index,
    });
    if (result.action === "list") {
      const nodes = result.nodes ?? [];
      const allocated = nodes.filter((node) => node.allocated);
      const lines = [`=== Attribute nodes: ${allocated.length} allocated of ${nodes.length} ===`];
      for (const node of (allocated.length > 0 ? allocated : nodes).slice(0, 100)) {
        lines.push(`- ${node.nodeId} ${node.name ?? ""}${node.attribute ? ` -> ${node.attribute}` : ""}`);
      }
      return { content: [{ type: "text" as const, text: lines.join("\n") }] };
    }
    const tree = result.tree;
    const points = tree ? ` (points ${tree.pointsUsed ?? "?"}/${tree.pointsBudget ?? "?"})` : "";
    return {
      content: [{
        type: "text" as const,
        text: `Attribute node ${String(result.nodeId ?? "?")} set to ${String(result.attribute ?? "?")}${points}.`,
      }],
    };
  });
}

export async function handlePob2Runes(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 runes", async () => {
    const lua = await client(context);
    const result: Pob2Runes = await lua.runes({
      action: args.action ?? "list",
      slot: args.slot,
      index: args.index,
      rune: args.rune,
    });
    const lines = [`=== Runes: ${result.slot} — ${result.item ?? "?"} ===`];
    lines.push(`Sockets: ${result.socketCount}`);
    for (let i = 0; i < result.socketCount; i += 1) {
      lines.push(`  [${i + 1}] ${result.runes?.[i] ?? "None"}`);
    }
    if (result.valid.length > 0) {
      lines.push("", "Valid runes:");
      for (const rune of result.valid) lines.push(`- ${rune.name}${rune.type ? ` (${rune.type})` : ""}`);
    }
    return { content: [{ type: "text" as const, text: lines.join("\n") }] };
  });
}

export async function handlePob2MinionLibrary(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 minion library", async () => {
    const lua = await client(context);
    const action = String(args.action ?? "list");
    const result = await lua.minionLibrary({
      kind: args.kind ?? "spectre",
      action,
      query: args.query,
      category: args.category,
      id: args.id,
    });
    const minions = (result.minions as Array<{ id: string; name: string; category?: string }>) ?? [];
    const lines = [`=== ${String(result.kind ?? "spectre")} library (${result.count ?? minions.length}) ===`];
    for (const minion of minions) {
      lines.push(`- ${minion.name} (${minion.id})${minion.category ? ` [${minion.category}]` : ""}`);
    }
    return { content: [{ type: "text" as const, text: lines.join("\n") }] };
  });
}

export async function handlePob2Craft(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 craft", async () => {
    const lua = await client(context);
    const action = String(args.action ?? "list_bases");
    const result = await lua.craft({
      action,
      query: args.query,
      type: args.base_type,
      limit: args.limit,
      base: args.base,
      name: args.name,
      rarity: args.rarity,
      mods: args.corrupted_mods ?? args.mods,
      quality: args.quality,
      corrupted: args.corrupted,
      slot: args.slot,
      node: args.node,
    });
    if (action === "list_bases") {
      const bases = (result.bases as Array<{ name: string; type?: string; implicit?: string; level?: number }>) ?? [];
      const lines = [`=== Bases: ${result.returned} of ${result.total} ===`];
      for (const base of bases) {
        lines.push(`- ${base.name} (${base.type ?? "?"})${base.level ? ` level ${base.level}` : ""}${base.implicit ? ` — ${base.implicit}` : ""}`);
      }
      return { content: [{ type: "text" as const, text: lines.join("\n") }] };
    }
    if (action === "create_item") {
      return {
        content: [{
          type: "text" as const,
          text: `Created ${String(result.item ?? "item")} (${String(result.base ?? "?")}, ${String(result.rarity ?? "?")}), id ${String(result.id ?? "?")}.\n${String(result.raw ?? "")}`,
        }],
      };
    }
    if (action === "anoint") {
      return { content: [{ type: "text" as const, text: `Anointed ${String(result.slot ?? "?")} with ${String(result.node ?? "?")}.\n${String(result.raw ?? "")}` }] };
    }
    if (action === "corrupt") {
      return { content: [{ type: "text" as const, text: `Corrupted ${String(result.slot ?? "?")} (${String(result.item ?? "?")}).\n${String(result.raw ?? "")}` }] };
    }
    return { content: [{ type: "text" as const, text: `Craft action "${action}" applied.` }] };
  });
}

export async function handlePob2Party(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 party", async () => {
    const lua = await client(context);
    const action = String(args.action ?? "get");
    const result: Pob2Party = await lua.party({
      action,
      data: args.data,
      code: args.code,
      enable_export: args.enable_export,
    });
    if (action === "get") {
      const lines = [`=== Party buffs (export ${result.enableExportBuffs ? "on" : "off"}) ===`];
      for (const [field, text] of Object.entries(result.data ?? {})) {
        lines.push(`${field}: ${text ? text.replace(/\n/g, " | ").slice(0, 300) : "(empty)"}`);
      }
      return { content: [{ type: "text" as const, text: lines.join("\n") }] };
    }
    if (action === "export") {
      const lines = [`=== Exported party buffs (export ${result.enableExportBuffs ? "on" : "off"}) ===`];
      for (const [kind, text] of Object.entries(result.exports ?? {})) {
        lines.push(`${kind}: ${text ? text.replace(/\n/g, " | ").slice(0, 300) : "(empty)"}`);
      }
      return { content: [{ type: "text" as const, text: lines.join("\n") }] };
    }
    if (action === "import_code") {
      return { content: [{ type: "text" as const, text: `Imported ${result.imported ?? 0} party buff block(s).` }] };
    }
    return { content: [{ type: "text" as const, text: `Party action "${action}" applied. Export is ${result.enableExportBuffs ? "on" : "off"}.` }] };
  });
}

export async function handlePob2Undo(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 undo", async () => {
    const lua = await client(context);
    const result: Pob2UndoStatus = await lua.undoRedo({
      tab: args.tab ?? "items",
      action: args.action ?? "status",
    });
    return {
      content: [{
        type: "text" as const,
        text: `Undo (${result.tab}): can undo ${result.canUndo}, can redo ${result.canRedo}; depth ${result.undoDepth}/${result.redoDepth}.`,
      }],
    };
  });
}

const auditSockets = (items: Awaited<ReturnType<PoBLuaApiClient["getItems"]>>, skills: Awaited<ReturnType<PoBLuaApiClient["getSkills"]>>) => {
  const bySlot = new Map(items.filter((item) => item.shown !== false).map((item) => [item.slot, item]));
  const groupsBySlot = new Map<string, Array<{ gems: number; largest: number }>>();
  for (const group of skills.groups ?? []) {
    if (!group.slot || group.enabled === false) continue;
    const gems = (group.gems ?? []).filter((gem) => gem.enabled !== false).length;
    if (gems === 0) continue;
    const list = groupsBySlot.get(group.slot) ?? [];
    list.push({ gems, largest: gems });
    groupsBySlot.set(group.slot, list);
  }
  const rows: string[] = [];
  let bad = 0;
  for (const [slot, groups] of groupsBySlot.entries()) {
    const item = bySlot.get(slot);
    const raw = item?.raw ?? "";
    const sockets = raw.match(/^Sockets:\s*(.+)$/m)?.[1]?.trim() ?? "";
    const total = sockets ? sockets.split(/[- ]/).filter(Boolean).length : 0;
    const maxLink = sockets ? Math.max(...sockets.split(" ").map((group) => group.split("-").length)) : 0;
    const gems = groups.reduce((sum, group) => sum + group.gems, 0);
    const largest = Math.max(...groups.map((group) => group.largest));
    const ok = gems <= total && largest <= maxLink;
    if (!ok) bad += 1;
    rows.push(`${ok ? "OK " : "BAD"} ${slot.padEnd(12)} gems ${gems} (link ${largest}) | sockets ${sockets || "none"}${item?.name ? ` | ${item.name}` : ""}`);
  }
  return { rows, bad };
};

const auditItems = (items: Awaited<ReturnType<PoBLuaApiClient["getItems"]>>) => {
  const rows: string[] = [];
  let bad = 0;
  for (const item of items.filter((entry) => entry.shown !== false && entry.raw)) {
    const lines = (item.raw as string).split("\n").map((line) => line.trim());
    const implicitLine = lines.find((line) => /^Implicits:\s*\d+/.test(line));
    const declared = implicitLine ? Number(implicitLine.match(/\d+/)?.[0] ?? 0) : 0;
    // PoE2's "Implicits: N" includes socketed runes ({enchant}{rune}...).
    // Runes are not part of the 2 base + 2 eldritch legality limit.
    const runes = lines.filter((line) => line.includes("{rune}")).length;
    const implicits = Math.max(0, declared - runes);
    const exarch = lines.filter((line) => line.startsWith("{exarch}")).length;
    const eater = lines.filter((line) => line.startsWith("{eater}")).length;
    const problems: string[] = [];
    if (implicits > 4) problems.push(`Implicits ${implicits} > 4 (excluding ${runes} rune line(s))`);
    if (exarch > 1) problems.push(`{exarch} ${exarch} > 1`);
    if (eater > 1) problems.push(`{eater} ${eater} > 1`);
    if (problems.length > 0) bad += 1;
    rows.push(`${problems.length ? "BAD" : "OK "} ${item.slot.padEnd(12)} implicits ${implicits}${runes ? ` (+${runes} rune)` : ""}, exarch ${exarch}, eater ${eater}${problems.length ? ` — ${problems.join("; ")}` : ""}`);
  }
  return { rows, bad };
};

export async function handlePob2Audit(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 audit", async () => {
    const lua = await client(context);
    const action = String(args.action ?? "all");
    const lines: string[] = [];
    let failures = 0;

    if (action === "points" || action === "all") {
      const tree = await lua.getTree();
      const info = await lua.getBuildInfo();
      const budget = tree.pointsBudget ?? 0;
      const used = tree.commonPointsUsed ?? tree.pointsUsed ?? 0;
      const spare = budget - used;
      const ceiling = args.ceiling === true;
      if (spare < 0 || (ceiling && spare !== 0)) failures += 1;
      lines.push("=== Points ===");
      lines.push(`Level ${info.level ?? "?"}: common ${used}/${budget} (${spare >= 0 ? `spare ${spare}` : `OVER by ${-spare}`}), ascendancy ${tree.ascendancyPointsUsed ?? 0}/${tree.ascendancyPointsMax ?? 8}${ceiling ? " [ceiling: 0 spare required]" : ""}`);
      if (tree.weaponSet1Used || tree.weaponSet2Used) {
        lines.push(`Weapon sets: ${tree.weaponSet1Used ?? 0}/${tree.weaponSet2Used ?? 0}, budget ${tree.weaponSetBudget ?? 0}`);
      }
    }

    if (action === "items" || action === "all") {
      const items = await lua.getItems();
      const report = auditItems(items);
      failures += report.bad;
      lines.push("", "=== Item implicits ===", ...report.rows);
    }

    if (action === "sockets" || action === "all") {
      // The Lua bridge handles one request at a time; keep these sequential.
      const items = await lua.getItems();
      const skills = await lua.getSkills();
      const report = auditSockets(items, skills);
      failures += report.bad;
      lines.push("", "=== Sockets vs gems ===", ...report.rows);
    }

    if (action === "cost" || action === "all") {
      const stats = await lua.getStats([
        "ManaPerSecondCost", "ManaRegenRecovery", "ManaLeechGainRate", "ManaOnHitRate", "ManaCost", "ManaUnreserved",
        "ManaCostPayablePool", "LifePerSecondCost", "LifeRegenRecovery", "LifeLeechGainRate",
      ]);
      const n = (key: string) => Number(stats[key] ?? 0);
      const manaRecovery = n("ManaRegenRecovery") + n("ManaLeechGainRate") + n("ManaOnHitRate");
      const lifeRecovery = n("LifeRegenRecovery") + n("LifeLeechGainRate");
      const manaOk = n("ManaPerSecondCost") <= manaRecovery;
      const lifeOk = n("LifePerSecondCost") <= lifeRecovery;
      const castPool = n("ManaCostPayablePool") || n("ManaUnreserved");
      const canCast = n("ManaCost") <= castPool;
      if (!manaOk || !lifeOk || !canCast) failures += 1;
      lines.push("", "=== Cost sustain ===");
      lines.push(`Initial cast: cost ${n("ManaCost").toFixed(0)} vs payable pool ${castPool.toFixed(0)} — ${canCast ? "OK" : "CANNOT CAST"}`);
      lines.push(`Mana ${n("ManaPerSecondCost").toFixed(2)}/s vs recovery ${manaRecovery.toFixed(2)}/s — ${manaOk ? "OK" : "NOT SUSTAINED"} (pool ${n("ManaUnreserved").toFixed(0)})`);
      lines.push(`Life ${n("LifePerSecondCost").toFixed(2)}/s vs recovery ${lifeRecovery.toFixed(2)}/s — ${lifeOk ? "OK" : "NOT SUSTAINED"}`);
    }

    lines.push("", failures === 0 ? "Audit: PASS" : `Audit: ${failures} problem(s)`);
    return { content: [{ type: "text" as const, text: lines.join("\n") }] };
  });
}

export async function handlePob2Builds(context: Pob2BuildsContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 builds", async () => {
    const action = String(args.action ?? "list");
    if (action === "list") {
      const builds = await context.buildService?.listBuilds();
      if (!builds) throw new Error("buildService is not available");
      return { content: [{ type: "text" as const, text: builds.length ? builds.map((build, index) => `${index + 1}. ${build}`).join("\n") : "No builds found." }] };
    }
    const from = typeof args.from === "string" ? args.from : "";
    const to = typeof args.to === "string" ? args.to : "";
    if (!from) throw new Error("from is required");
    const source = resolveBuildFile(from, context.pobDirectory);
    if (action === "rename" || action === "copy") {
      if (!to) throw new Error("to is required");
      const destination = resolveBuildFile(to, context.pobDirectory);
      if (action === "rename") {
        await fs.rename(source, destination);
        return { content: [{ type: "text" as const, text: `Renamed ${from} → ${to}.` }] };
      }
      await fs.copyFile(source, destination);
      return { content: [{ type: "text" as const, text: `Copied ${from} → ${to}.` }] };
    }
    if (action === "delete") {
      if (args.confirm !== true) throw new Error("delete requires confirm: true (builds under POB_DIRECTORY are removed)");
      await fs.unlink(source);
      return { content: [{ type: "text" as const, text: `Deleted ${from}.` }] };
    }
    throw new Error(`invalid action '${action}' (list, rename, copy, delete)`);
  });
}

export async function handleListTreeVersions(context: Pob2HandlerContext) {
  return wrapHandler("list tree versions", async () => {
    const lua = await client(context);
    const result = await lua.listTreeVersions();
    const lines = [`=== Tree versions (latest ${result.latest}) ===`];
    for (const version of result.versions) {
      lines.push(`${version.current ? "*" : " "} ${version.id} — ${version.display}${version.latest ? " (latest)" : ""}`);
    }
    return { content: [{ type: "text" as const, text: lines.join("\n") }] };
  });
}

export async function handleConvertTreeVersion(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("convert tree version", async () => {
    const lua = await client(context);
    if (typeof args.version !== "string" || args.version.trim() === "") {
      throw new Error("convert_tree_version requires version (use list_tree_versions)");
    }
    const result = await lua.convertTreeVersion({
      version: args.version,
      remove: args.remove === true,
      all: args.all === true,
    });
    const specs = (result.specs as Array<{ index: number; title: string; active: boolean; treeVersion: string }>) ?? [];
    const mode = args.all === true ? "all specs" : args.remove === true ? "old spec removed" : "old spec kept";
    const lines = [`Converted tree to ${args.version} (${mode}).`, ""];
    for (const spec of specs) {
      lines.push(`${spec.active ? "*" : " "} [${spec.index}] ${spec.title} — ${spec.treeVersion}`);
    }
    return { content: [{ type: "text" as const, text: lines.join("\n") }] };
  });
}
