// Wording audit: every equipped item (all item sets) of the given builds through PoB's own parser; lists mod lines PoB cannot turn
// into modifiers (they calculate as nothing).   node wording_check.mjs <build.xml> ...
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
const pob = await connect();
const seen = new Map();
for (const f of process.argv.slice(2)) {
  const x = fs.readFileSync(f, "utf8");
  const items = Object.fromEntries([...x.matchAll(/<Item id="(\d+)"[^>]*>([\s\S]*?)<\/Item>/g)].map((m) => [m[1], m[2]]));
  const used = new Set([...x.matchAll(/<Slot [^>]*itemId="(\d+)"/g)].map((m) => m[1]).filter((i) => i !== "0"));
  for (const id of used) {
    const raw = (items[id] || "").replace(/<ModRange[^>]*\/>/g, "").replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&amp;/g, "&").split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
    if (!raw) continue;
    const key = raw;
    if (!seen.has(key)) {
      const r = await pob.call("parse_item", { text: raw });
      const m = r.match(/could not turn \d+ mod line\(s\)[^:]*: (.*)/);
      seen.set(key, { name: raw.split("\n").slice(1, 3).join(" / "), bad: m ? m[1] : "", files: new Set() });
    }
    seen.get(key).files.add(f);
  }
}
let n = 0;
for (const v of seen.values()) if (v.bad) { n++; console.log(`НЕ РАЗОБРАНО: ${v.name}: ${v.bad}  [${[...v.files].join(", ")}]`); }
console.log(`вещей проверено: ${seen.size}, с неразобранными строками: ${n}`);
pob.close(); process.exit(0);
