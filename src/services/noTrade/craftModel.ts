/**
 * Craft emulation for the no-trade mode.
 *
 * Not a probability model of the game: a seeded draw over the mod pool PoB2
 * itself exposes (`weightKey`/`weightVal`, `level`, `group`). Same seed and
 * inputs produce the same item. Values are the median of each range, so an
 * item is never better than the listed tier's middle roll.
 */
import type { EssenceRecord, ModRecord, Poe2Data } from "./data.js";
import {
  essencesForSlot,
  modWeightForBase,
  runesForSlot,
  type CraftEffort,
  type NoTradePolicy,
  type RuneOffer,
} from "./policy.js";

export type ItemRarity = "Normal" | "Rare";

export interface CraftedItem {
  slot: string;
  baseName: string;
  baseType: string;
  ilvl: number;
  rarity: ItemRarity;
  prefixes: ModRecord[];
  suffixes: ModRecord[];
  essence?: EssenceRecord;
  runes: RuneOffer[];
  implicitLines: string[];
  modLines: string[];
  runeLines: string[];
  req?: { level?: number; str?: number; dex?: number; int?: number };
  text: string;
}

export interface CraftItemArgs {
  data: Poe2Data;
  policy: NoTradePolicy;
  slot: string;
  baseName: string;
  ilvl: number;
  effort: CraftEffort;
  rng: () => number;
  essenceId?: string;
}

/** mulberry32: small, fast, deterministic. */
export function createRng(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

const RANGE = /\((\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\)/g;

const MOD_UNIT =
  /%|to |per |Damage|Life|Mana|Resistance|Armour|Evasion|Accuracy|Speed|Critical|Skill|Attack|Spell|Minion|Stun|Block|Spirit|Rarity|Fire|Cold|Lightning|Chaos|Physical|Elemental|Regenerat|Leech|Thorns|Ward|Energy Shield|Charges?/i;

/**
 * PoB2 cannot parse rune flavour text or unique-rune special lines, and an
 * unparsed line would mark the generated item as suspicious. Keep only lines
 * that look like a stat.
 */
function isModLike(line: string): boolean {
  return /\d/.test(line) && MOD_UNIT.test(line);
}

/** Replace every `(a-b)` with the rounded-down midpoint. */
export function medianRoll(line: string): string {
  return line.replace(RANGE, (_match, low: string, high: string) => {
    const middle = Math.floor((Number(low) + Number(high)) / 2);
    return String(middle);
  });
}

function randomModCount(effort: CraftEffort, rng: () => number): number {
  const [min, max] =
    effort === "league-start" ? [1, 2] : effort === "mid" ? [2, 3] : [3, 4];
  return min + Math.floor(rng() * (max - min + 1));
}

function weightedPick<T>(items: T[], weights: number[], rng: () => number): T | undefined {
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  if (total <= 0) return undefined;
  let roll = rng() * total;
  for (let index = 0; index < items.length; index += 1) {
    roll -= weights[index];
    if (roll <= 0) return items[index];
  }
  return items[items.length - 1];
}

export function buildItemText(item: CraftedItem): string {
  const lines: string[] = [];
  if (item.rarity === "Rare") {
    lines.push("Rarity: Rare", `Crafted ${item.baseName}`, item.baseName);
  } else {
    lines.push("Rarity: Normal", item.baseName);
  }

  const req = item.req ?? {};
  const reqParts = [
    req.level ? `Level ${req.level}` : "",
    req.str ? `${req.str} Str` : "",
    req.dex ? `${req.dex} Dex` : "",
    req.int ? `${req.int} Int` : "",
  ].filter(Boolean);
  if (reqParts.length > 0) {
    lines.push("Requirements:", `Requires: ${reqParts.join(", ")}`);
  }

  if (item.runes.length > 0) {
    lines.push(`Sockets: ${item.runes.map(() => "S").join(" ")}`);
    for (const rune of item.runes) lines.push(`Rune: ${rune.name}`);
  }

  const implicitCount = item.implicitLines.length + item.runeLines.length;
  lines.push(`Item Level: ${item.ilvl}`, `Implicits: ${implicitCount}`);
  lines.push(...item.implicitLines);
  lines.push(...item.runeLines.map((line) => `{enchant}{rune}${line}`));
  lines.push(...item.modLines);
  return lines.join("\n");
}

export function craftItem(args: CraftItemArgs): CraftedItem {
  const { data, policy, slot, baseName, ilvl, effort, rng, essenceId } = args;
  const base = data.bases[baseName];
  if (!base) throw new Error(`unknown base: ${baseName}`);

  const prefixes: ModRecord[] = [];
  const suffixes: ModRecord[] = [];
  let essence: EssenceRecord | undefined;

  if (essenceId) {
    const offer = essencesForSlot(data, base, ilvl, effort, policy).find(
      (entry) => entry.id === essenceId,
    );
    const mod = offer ? data.mods[offer.modId] : undefined;
    if (offer && mod && mod.level <= ilvl) {
      if (mod.type === "Prefix" && prefixes.length < 3) {
        prefixes.push(mod);
        essence = offer.record;
      } else if (mod.type !== "Prefix" && suffixes.length < 3) {
        suffixes.push(mod);
        essence = offer.record;
      }
    }
  }

  const pool = Object.values(data.mods).filter(
    (mod) => mod.level <= ilvl && modWeightForBase(mod, base) > 0,
  );
  const used = new Set([...prefixes, ...suffixes].map((mod) => mod.group));
  const target = randomModCount(effort, rng);
  let placed = 0;
  let attempts = 0;

  while (placed < target && attempts < 200) {
    attempts += 1;
    const canPrefix = prefixes.length < 3;
    const canSuffix = suffixes.length < 3;
    if (!canPrefix && !canSuffix) break;
    const side: "Prefix" | "Suffix" =
      canPrefix && canSuffix ? (rng() < 0.5 ? "Prefix" : "Suffix") : canPrefix ? "Prefix" : "Suffix";
    const candidates = pool.filter((mod) => mod.type === side && !used.has(mod.group));
    if (candidates.length === 0) continue;
    const weights = candidates.map((mod) => modWeightForBase(mod, base));
    const chosen = weightedPick(candidates, weights, rng);
    if (!chosen) break;
    (side === "Prefix" ? prefixes : suffixes).push(chosen);
    used.add(chosen.group);
    placed += 1;
  }

  const socketLimit = base.socketLimit ?? 0;
  const runeOffers = runesForSlot(data, base, policy).slice(0, socketLimit);

  const item: CraftedItem = {
    slot,
    baseName,
    baseType: base.type,
    ilvl,
    rarity: "Rare",
    prefixes,
    suffixes,
    essence,
    runes: runeOffers,
    implicitLines: base.implicit ? [medianRoll(base.implicit)] : [],
    modLines: [...prefixes, ...suffixes].flatMap((mod) => mod.lines.map(medianRoll)),
    runeLines: runeOffers.flatMap((rune) =>
      rune.record.lines.filter(isModLike).map(medianRoll),
    ),
    req: base.req,
    text: "",
  };
  item.text = buildItemText(item);
  return item;
}

export function craftVariants(args: CraftItemArgs, count: number): CraftedItem[] {
  const items: CraftedItem[] = [];
  for (let index = 0; index < count; index += 1) {
    items.push(craftItem(args));
  }
  return items;
}

export function whiteItem(
  slot: string,
  baseName: string,
  base: { type: string; implicit?: string; req?: { level?: number; str?: number; dex?: number; int?: number } },
  ilvl: number,
): CraftedItem {
  const item: CraftedItem = {
    slot,
    baseName,
    baseType: base.type,
    ilvl,
    rarity: "Normal",
    prefixes: [],
    suffixes: [],
    runes: [],
    implicitLines: base.implicit ? [medianRoll(base.implicit)] : [],
    modLines: [],
    runeLines: [],
    req: base.req,
    text: "",
  };
  item.text = buildItemText(item);
  return item;
}

/** Same item with its runes removed: the fallback when PoB2 cannot parse a rune. */
export function withoutRunes(item: CraftedItem): CraftedItem {
  const stripped: CraftedItem = {
    ...item,
    runes: [],
    runeLines: [],
    text: "",
  };
  stripped.text = buildItemText(stripped);
  return stripped;
}
