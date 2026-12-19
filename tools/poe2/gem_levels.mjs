// PoB2 gem level requirements (character level, not the uncut gem drop level).
//
// The client SkillGems.MinLevelReq is the uncut gem's drop level: Bone Cage
// and Living Bomb have 7 there, but at gem level 3 their actual character
// requirement is 6 (PoB2 Data/Skills: levelRequirement = 6). Any layer that
// gates B1 (level 6) by MinLevelReq wrongly excludes them.
//
// This module parses Data/Gems.lua (name -> grantedEffectId) and
// Data/Skills/*.lua (grantedEffectId -> levels[level].levelRequirement).
import fs from "node:fs";
import path from "node:path";

function matchingBrace(text, openIdx) {
  let depth = 0;
  for (let i = openIdx; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      i++;
      while (i < text.length && text[i] !== '"') {
        if (text[i] === "\\") i++;
        i++;
      }
    } else if (c === "{") {
      depth++;
    } else if (c === "}") {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function parseLevels(block) {
  const lv = block.indexOf("levels = {");
  if (lv < 0) return null;
  const open = block.indexOf("{", lv);
  const end = matchingBrace(block, open);
  if (end < 0) return null;
  const body = block.slice(open + 1, end);
  const levels = new Map();
  let i = 0;
  while (i < body.length) {
    const m = /\[(\d+)\]\s*=\s*\{/.exec(body.slice(i));
    if (!m) break;
    const entryOpen = i + m.index + m[0].length - 1;
    const entryEnd = matchingBrace(body, entryOpen);
    if (entryEnd < 0) break;
    const entry = body.slice(entryOpen + 1, entryEnd);
    const req = /levelRequirement\s*=\s*(-?\d+)/.exec(entry);
    if (req) levels.set(Number(m[1]), Number(req[1]));
    i = entryEnd + 1;
  }
  return levels;
}

export function loadGemLevels(root) {
  const gemsPath = path.join(root, "Data", "Gems.lua");
  const gemsLua = fs.readFileSync(gemsPath, "utf8");
  const gemBlocks = [...gemsLua.matchAll(/\["[^"]+"\] = \{([\s\S]*?)\n\t\},/g)].map((m) => m[1]);
  const effectByName = new Map();
  const typeByName = new Map();
  for (const block of gemBlocks) {
    const name = block.match(/name = "([^"]+)"/)?.[1];
    if (!name) continue;
    const tier = Number(block.match(/\bTier = (\d+)/)?.[1] ?? 0);
    const prev = effectByName.get(name);
    if (prev && tier < prev.tier) continue;
    effectByName.set(name, {
      tier,
      effectId: block.match(/grantedEffectId = "([^"]+)"/)?.[1] ?? null,
    });
    typeByName.set(name, block.match(/gemType = "([^"]+)"/)?.[1] ?? null);
  }

  const skillsDir = path.join(root, "Data", "Skills");
  const files = fs.readdirSync(skillsDir).filter((f) => f.endsWith(".lua"));
  const levelsByEffect = new Map();
  for (const file of files) {
    const text = fs.readFileSync(path.join(skillsDir, file), "utf8");
    const re = /skills\["([^"]+)"\]\s*=\s*\{/g;
    let m;
    while ((m = re.exec(text))) {
      const effectId = m[1];
      if (![...effectByName.values()].some((g) => g.effectId === effectId)) continue;
      const open = text.indexOf("{", m.index);
      const end = matchingBrace(text, open);
      if (end < 0) continue;
      const block = text.slice(open, end + 1);
      const levels = parseLevels(block);
      if (levels) levelsByEffect.set(effectId, levels);
    }
  }

  return {
    levelRequirement(name, gemLevel) {
      const gem = effectByName.get(name);
      if (!gem?.effectId) return null;
      const levels = levelsByEffect.get(gem.effectId);
      if (!levels) return null;
      return levels.get(gemLevel) ?? null;
    },
    gemType(name) {
      return typeByName.get(name) ?? null;
    },
  };
}
