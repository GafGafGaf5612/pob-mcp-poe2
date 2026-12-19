// Item legality: implicit count and eldritch markers in a PoB build XML.
//   node item_check.mjs <build.xml> [...]
// A rare item can have 2 base implicits + up to 2 eldritch implicits (Exarch + Eater).
// More than that means the item text was assembled wrong (Tempest Fingers case: Implicits: 8).
import fs from "node:fs";

const LIMIT = 4;
let bad = 0;
for (const file of process.argv.slice(2)) {
  const x = fs.readFileSync(file, "utf8");
  const items = [...x.matchAll(/<Item id="(\d+)">([\s\S]*?)<\/Item>/g)];
  console.log(`${file}: ${items.length} items`);
  for (const [, id, raw] of items) {
    const lines = raw.split("\n").map((s) => s.trim());
    const name = lines[1] || lines[0] || "?";
    const imp = lines.find((l) => /^Implicits:\s*\d+/.test(l));
    const declared = imp ? Number(imp.match(/\d+/)[0]) : 0;
    // PoE2 counts socketed runes as implicits ({enchant}{rune}...). Runes are
    // not part of the 2 base + 2 eldritch legality limit.
    const runes = lines.filter((l) => l.includes("{rune}")).length;
    const n = Math.max(0, declared - runes);
    const exarch = lines.filter((l) => l.startsWith("{exarch}")).length;
    const eater = lines.filter((l) => l.startsWith("{eater}")).length;
    const hasExarchItem = lines.some((l) => l === "Searing Exarch Item");
    const hasEaterItem = lines.some((l) => l === "Eater of Worlds Item");
    const problems = [];
    if (n > LIMIT) problems.push(`Implicits ${n} > ${LIMIT}${runes ? ` (excluding ${runes} rune line(s))` : ""}`);
    if (exarch > 1) problems.push(`{exarch} lines ${exarch} > 1`);
    if (eater > 1) problems.push(`{eater} lines ${eater} > 1`);
    if (hasExarchItem && exarch === 0) problems.push("Searing Exarch Item without {exarch}");
    if (hasEaterItem && eater === 0) problems.push("Eater of Worlds Item without {eater}");
    if (problems.length) {
      bad++;
      console.log(`  FAIL id=${id} ${name}: ${problems.join("; ")}`);
    }
  }
}
console.log(bad ? `\n${bad} item(s) failed` : "\nall items OK");
process.exit(bad ? 1 : 0);
