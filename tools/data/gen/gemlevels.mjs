// Regenerate tools/data/gemlevels.json from the installed PoB source.
//
//   node tools/data/gen/gemlevels.mjs <pobSrc> [out.json]
//
// Shape: { "<gem name>": { "<gem level>": <character level requirement>, ... }, ... }
// Source: Data/Gems.lua (gem -> grantedEffectId) + Data/Skills/*.lua (levels[].levelRequirement).
// Verified 2026-11-22 against the committed gemlevels.json: 824/824 gems, every value equal.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

function takeBlock(text, openIndex, openLen) {
  let i = openIndex + openLen, depth = 1;
  const start = i;
  while (i < text.length && depth > 0) {
    const c = text[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    i++;
  }
  if (depth !== 0) throw new Error("unbalanced braces while parsing PoB data");
  return text.slice(start, i - 1);
}

function findBlocks(text, re) {
  const out = [];
  for (const m of text.matchAll(re)) out.push({ head: m, body: takeBlock(text, m.index + m[0].length - 1, 1) });
  return out;
}

export function buildGemlevels(src) {
  const read = (rel) => fs.readFileSync(path.join(src, rel), "utf8");
  const gems = [];
  for (const b of findBlocks(read("Data/Gems.lua"), /\["(Metadata\/[^"]+)"\] = \{/g)) {
    const name = (b.body.match(/\bname = "([^"]+)"/) || [])[1];
    const id = (b.body.match(/\bgrantedEffectId = "([^"]+)"/) || [])[1];
    if (name && id) gems.push({ name, id });
  }

  const skillsDir = path.join(src, "Data/Skills");
  const files = fs.readdirSync(skillsDir).filter((f) => f.endsWith(".lua")).sort();
  const levelsById = new Map();
  for (const file of files) {
    const text = fs.readFileSync(path.join(skillsDir, file), "utf8");
    for (const b of findBlocks(text, /skills\["([^"]+)"\] = \{/g)) {
      const lv = b.body.match(/\blevels = \{/);
      if (!lv) continue;
      const block = takeBlock(b.body, lv.index + lv[0].length - 1, 1);
      const rows = new Map();
      for (const r of findBlocks(block, /\[(\d+)\] = \{/g)) {
        const req = r.body.match(/\blevelRequirement = (\d+)/);
        if (req) rows.set(Number(r.head[1]), Number(req[1]));
      }
      if (rows.size) levelsById.set(b.head[1], rows);
    }
  }

  const out = {};
  const unmatched = [];
  for (const gem of gems.sort((a, b) => a.name.localeCompare(b.name))) {
    const rows = levelsById.get(gem.id);
    if (!rows) {
      unmatched.push(`${gem.name} (${gem.id})`);
      continue;
    }
    const levels = {};
    for (const lvl of [...rows.keys()].sort((a, b) => a - b)) levels[lvl] = rows.get(lvl);
    out[gem.name] = levels;
  }
  if (unmatched.length) throw new Error(`gem levels not found for: ${unmatched.join(", ")}`);
  return out;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [src, out] = process.argv.slice(2);
  if (!src) {
    console.error("usage: node tools/data/gen/gemlevels.mjs <pobSrc> [out.json]");
    process.exit(2);
  }
  const data = buildGemlevels(path.resolve(src));
  const text = JSON.stringify(data);
  if (out) {
    fs.writeFileSync(path.resolve(out), text);
    console.error(`${Object.keys(data).length} gems -> ${out}`);
  } else {
    process.stdout.write(text);
  }
}
