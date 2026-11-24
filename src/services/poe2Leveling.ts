/**
 * PoE2 leveling data.
 *
 * Rewards come from PoB2's `Data/QuestRewards.lua`: 30 permanent quest rewards
 * with their act, area, quest and recorded area level. Area levels come from the
 * installed 0.5.5h client (`WorldAreas`), matched by name. The two sources do not
 * always agree, so both levels are kept and a mismatch is reported rather than
 * silently preferring one.
 *
 * The client tables carry no campaign order and no gem rewards: `WorldAreas` has
 * connections but no sequence column, and `QuestRewards.lua` names no gems. This
 * module therefore never invents a route or a starter gem.
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolveConfiguredPoBLayout } from "../utils/pobLayout.js";
import { parseLuaLiteralFile, type LuaTable, type LuaValue } from "./modDataStore.js";

export interface QuestReward {
  act: number;
  chapter: string;
  area: string;
  info: string;
  stat: string | null;
  options: string[];
  questPoints: number;
  /** Area level recorded in PoB2's QuestRewards.lua. */
  recordedLevel: number;
  /** Area level in the installed client, when the area name matches. */
  clientLevel: number | null;
  clientAct: number | null;
  clientAreaId: string | null;
}

export interface ClientArea {
  id: string;
  name: string;
  act: number;
  level: number;
  isTown: boolean;
  isMap: boolean;
}

export interface GemRequirement {
  name: string;
  minLevel: number;
  rows: number;
}

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

const asTable = (value: LuaValue | undefined): LuaTable | null =>
  value !== null && typeof value === "object" ? value : null;

const readString = (table: LuaTable, key: string): string => {
  const value = table.fields.get(key);
  return typeof value === "string" ? value : "";
};

const readNumber = (table: LuaTable, key: string): number => {
  const value = table.fields.get(key);
  return typeof value === "number" ? value : 0;
};

const readStrings = (value: LuaValue | undefined): string[] => {
  const table = asTable(value);
  if (!table) return [];
  return table.array.filter((item): item is string => typeof item === "string");
};

/** Case- and punctuation-insensitive, ignoring a leading "The". */
export const normalizeAreaName = (value: string): string =>
  value
    .toLowerCase()
    .replace(/^the\s+/, "")
    .replace(/[^a-z0-9]+/g, "");

export function questRewardsPath(): string {
  const layout = resolveConfiguredPoBLayout();
  if (layout.game !== "poe2") {
    throw new Error("Quest rewards are read from a PoB2 install; POB_GAME is not poe2.");
  }
  return path.join(layout.src, "Data", "QuestRewards.lua");
}

/** Parses PoB2's QuestRewards.lua in file order, which is the data's own order. */
export function parseQuestRewards(text: string): QuestReward[] {
  const root = asTable(parseLuaLiteralFile(text));
  if (!root) throw new Error("QuestRewards.lua does not contain a Lua table");

  return root.array.flatMap((row): QuestReward[] => {
    const table = asTable(row);
    if (!table) return [];
    const area = readString(table, "Area");
    if (!area) return [];
    const stat = readString(table, "Stat");
    const options = readStrings(table.fields.get("Options"));
    return [
      {
        act: readNumber(table, "Act"),
        chapter: readString(table, "Description"),
        area,
        info: readString(table, "Info"),
        stat: stat || null,
        options,
        questPoints: readNumber(table, "questPoints"),
        recordedLevel: readNumber(table, "AreaLevel"),
        clientLevel: null,
        clientAct: null,
        clientAreaId: null,
      },
    ];
  });
}

export function loadQuestRewards(): QuestReward[] {
  const file = questRewardsPath();
  return parseQuestRewards(fs.readFileSync(file, "utf8"));
}

let areaCache: Promise<Map<string, ClientArea[]>> | null = null;

async function loadClientAreas(): Promise<Map<string, ClientArea[]>> {
  if (areaCache) return areaCache;
  areaCache = (async () => {
    const { loadTable } = await import(
      pathToFileURL(path.join(ROOT, "tools/poe2/client/decoded.mjs")).href
    );
    const rows: any[] = loadTable("WorldAreas");
    const byName = new Map<string, ClientArea[]>();
    for (const row of rows) {
      if (!row?.Name) continue;
      const area: ClientArea = {
        id: row.Id,
        name: row.Name,
        act: Number(row.Act ?? 0),
        level: Number(row.AreaLevel ?? 0),
        isTown: Boolean(row.IsTown),
        isMap: Boolean(row.IsMapArea),
      };
      const key = normalizeAreaName(row.Name);
      const list = byName.get(key) ?? [];
      list.push(area);
      byName.set(key, list);
    }
    return byName;
  })();
  return areaCache;
}

/**
 * Attaches client levels to the rewards. When several client rows share a name,
 * the one whose level equals PoB2's recorded level wins; otherwise the first row
 * (lowest `_index`) is used and the difference is reported.
 */
export async function attachClientAreas(rewards: QuestReward[]): Promise<QuestReward[]> {
  const byName = await loadClientAreas();
  for (const reward of rewards) {
    const rows = byName.get(normalizeAreaName(reward.area)) ?? [];
    const picked =
      rows.find((area) => area.level === reward.recordedLevel) ?? rows[0] ?? null;
    reward.clientLevel = picked ? picked.level : null;
    reward.clientAct = picked ? picked.act : null;
    reward.clientAreaId = picked ? picked.id : null;
  }
  return rewards;
}

let gemCache: Promise<Map<string, GemRequirement>> | null = null;

/** Client SkillGems.MinLevelReq for a gem item name; null when the name is absent. */
export async function findGemRequirement(name: string): Promise<GemRequirement | null> {
  if (!gemCache) {
    gemCache = (async () => {
      const { loadTable } = await import(
        pathToFileURL(path.join(ROOT, "tools/poe2/client/decoded.mjs")).href
      );
      const gems: any[] = loadTable("SkillGems");
      const bases: any[] = loadTable("BaseItemTypes");
      const map = new Map<string, GemRequirement>();
      for (const gem of gems) {
        const baseName = bases[gem.BaseItemType]?.Name;
        if (!baseName) continue;
        const key = baseName.toLowerCase();
        const minLevel = Number(gem.MinLevelReq ?? 0);
        const previous = map.get(key);
        if (!previous) {
          map.set(key, { name: baseName, minLevel, rows: 1 });
        } else {
          previous.rows += 1;
          previous.minLevel = Math.min(previous.minLevel, minLevel);
        }
      }
      return map;
    })();
  }
  const requirements = await gemCache;
  return requirements.get(name.toLowerCase()) ?? null;
}

const chapterOrder = (chapter: string): number => {
  const act = /^Act\s+(\d+)/i.exec(chapter);
  if (act) return Number(act[1]);
  const interlude = /^Interlude\s+(\d+)/i.exec(chapter);
  if (interlude) return 4 + Number(interlude[1]);
  if (/^Epilog/i.test(chapter)) return 8;
  return 99;
};

export interface Poe2LevelingPlan {
  rewards: QuestReward[];
  chapters: Array<{ chapter: string; act: number; rewards: QuestReward[]; questPoints: number }>;
  totalQuestPoints: number;
  mismatchedLevels: number;
  unmatchedAreas: number;
}

export async function buildPoe2LevelingData(rewards = loadQuestRewards()): Promise<Poe2LevelingPlan> {
  const enriched = await attachClientAreas(rewards);
  const chapters: Poe2LevelingPlan["chapters"] = [];
  for (const reward of enriched) {
    const last = chapters[chapters.length - 1];
    if (last && last.chapter === reward.chapter) {
      last.rewards.push(reward);
      last.questPoints += reward.questPoints;
    } else {
      chapters.push({
        chapter: reward.chapter,
        act: reward.act,
        rewards: [reward],
        questPoints: reward.questPoints,
      });
    }
  }
  chapters.sort((a, b) => chapterOrder(a.chapter) - chapterOrder(b.chapter));

  return {
    rewards: enriched,
    chapters,
    totalQuestPoints: enriched.reduce((sum, reward) => sum + reward.questPoints, 0),
    mismatchedLevels: enriched.filter(
      (reward) => reward.clientLevel !== null && reward.clientLevel !== reward.recordedLevel,
    ).length,
    unmatchedAreas: enriched.filter((reward) => reward.clientLevel === null).length,
  };
}

const rewardText = (reward: QuestReward): string => {
  const clean = (value: string): string => value.replace(/\s*\r?\n\s*/g, "; ").trim();
  if (reward.stat) return clean(reward.stat);
  if (reward.options.length > 0) return `Choose: ${reward.options.map(clean).join(" / ")}`;
  return "no stat recorded";
};

const areaLevelText = (reward: QuestReward): string => {
  if (reward.clientLevel === null) return `? (PoB2 records ${reward.recordedLevel})`;
  if (reward.clientLevel === reward.recordedLevel) return String(reward.clientLevel);
  return `${reward.clientLevel} (PoB2 records ${reward.recordedLevel})`;
};

/** Markdown plan; every number is traceable to QuestRewards.lua or WorldAreas. */
export function formatPoe2LevelingPlan(
  plan: Poe2LevelingPlan,
  identity: { className?: string | null; ascendancy?: string | null; mainSkill?: string | null },
  gem: GemRequirement | null,
): string {
  const title = identity.className
    ? `# Leveling Plan (PoE2): ${identity.className}${identity.ascendancy ? ` (${identity.ascendancy})` : ""}`
    : "# Leveling Plan (PoE2)";
  const lines: string[] = [title];

  if (!identity.className) {
    lines.push(
      "",
      "> No class was resolved. The reward plan below is still complete; pass `build_name` or `class_name` to title it for a build.",
    );
  }
  lines.push(`**Main skill:** ${identity.mainSkill ?? "not resolved"}`);
  if (gem) {
    lines.push(
      `**Gem item level:** ${gem.name} requires character level ${gem.minLevel} (client SkillGems.MinLevelReq; ${gem.rows} row${gem.rows === 1 ? "" : "s"}). This is the gem item's requirement, not the uncut-gem level curve.`,
    );
  } else if (identity.mainSkill) {
    lines.push(
      `**Gem item level:** "${identity.mainSkill}" is not in client SkillGems by BaseItemTypes name, so its requirement is not verified.`,
    );
  }

  lines.push(
    "",
    "## Data",
    `- Rewards and chapters: PoB2 0.23.1 \`Data/QuestRewards.lua\` (${plan.rewards.length} entries).`,
    `- Area levels: installed client 0.5.5h \`WorldAreas\` (${plan.rewards.length - plan.unmatchedAreas}/${plan.rewards.length} matched by name).`,
    `- Level disagreements: ${plan.mismatchedLevels}; unmatched areas: ${plan.unmatchedAreas}.`,
    "",
  );

  for (const chapter of plan.chapters) {
    const actLabel = new RegExp(`^Act\\s+${chapter.act}\\b`, "i").test(chapter.chapter)
      ? ""
      : chapter.act
        ? ` (Act ${chapter.act})`
        : "";
    lines.push(`## ${chapter.chapter}${actLabel}`, "");
    lines.push("| Area | Client level | Reward | Quest |");
    lines.push("|---|---|---|---|");
    for (const reward of chapter.rewards) {
      lines.push(`| ${reward.area} | ${areaLevelText(reward)} | ${rewardText(reward)} | ${reward.info} |`);
    }
    lines.push("");
    if (chapter.questPoints > 0) {
      lines.push(`Weapon-set passive points: ${chapter.questPoints}`, "");
    }
  }

  lines.push(
    "## Totals",
    `- ${plan.rewards.length} permanent rewards in ${plan.chapters.length} chapters.`,
    `- ${plan.totalQuestPoints} weapon-set passive points from \`questPoints\`.`,
    "",
    "## Not in the data",
    "- Campaign order: the client has area connections but no order column, so rewards are listed in `QuestRewards.lua` order.",
    "- Gem rewards: `QuestRewards.lua` names no gems and the client has no class-to-gem table; no starter or support recommendation is invented.",
    "- Ascendancy trials: not named in the quest reward table.",
    "- Where client and PoB2 levels disagree, both are shown; neither is silently preferred.",
    "",
    "Use `support_skill` for support choices, `get_gem_links` for a loaded build's links, and `check_boss_readiness` for boss HP.",
  );

  return lines.join("\n");
}
