// Passive-point budget vs character level + quest books.
//   node points_check.mjs <build.xml> [act]
// PoB itself counts quest points in Build.lua (acts table) but does NOT cap allocation by level:
// its point display is "used / 99+23+extra" (level 100), and only the "Required Level" tooltip
// applies the books. This script does the actual per-level check.
import fs from "node:fs";
import { data } from "../lib/paths.mjs";

const T = JSON.parse(fs.readFileSync(data("tree330_stats.json"), "utf8"));
// Path of Building src/Modules/Build.lua: acts = { [act] = { level, questPoints } }
const ACTS = {
  1: [1, 0], 2: [12, 2], 3: [22, 4], 4: [32, 6], 5: [40, 7],
  6: [44, 9], 7: [50, 12], 8: [54, 15], 9: [60, 18], 10: [64, 20], 11: [67, 23],
};

const args = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const ceiling = process.argv.includes("--ceiling");
const file = args[0];
if (!file) { console.error("usage: node points_check.mjs <build.xml> [act] [--ceiling]"); process.exit(2); }
const x = fs.readFileSync(file, "utf8");
const b = x.match(/<Build [^>]*>/)?.[0] ?? "";
const level = Number((b.match(/level="(\d+)"/) || [])[1] || 1);
const bandit = (b.match(/bandit="([^"]*)"/) || [])[1] || "None";
const extra = bandit === "None" ? 1 : 0;
const specs = [...x.matchAll(/<Spec [^>]*>/g)].map((m) => m[0]);
const active = Number((x.match(/<Tree [^>]*activeSpec="(\d+)"/) || [])[1] || 1);
const spec = specs[active - 1] || specs[0];
const nodes = (spec.match(/nodes="([^"]*)"/)?.[1] || "").split(",").filter(Boolean);
const asc = nodes.filter((n) => T[n]?.asc);
const ascNames = new Set(asc.map((n) => T[n].asc));
const ascPaid = asc.length - ascNames.size; // one free AscendClassStart per ascendancy line
const normal = nodes.length - asc.length;
const masteries = nodes.filter((n) => T[n]?.mastery).length;

const act = args[1] ? Number(args[1]) : Object.keys(ACTS).filter((a) => ACTS[a][0] <= level).pop();
const quest = ACTS[act]?.[1] ?? 0;
const maxNormal = level - 1 + quest + extra;
const over = normal - maxNormal;
console.log(`${file}`);
console.log(`  level ${level}, act ${act}, bandit ${bandit} (extra ${extra})`);
console.log(`  allocated ${nodes.length} total: normal ${normal} (masteries ${masteries}) + ascendancy ${ascPaid} paid + ${ascNames.size} start`);
console.log(`  quest points through act ${act}: ${quest}; max normal at level ${level}: ${maxNormal}`);
console.log(`  ${over > 0 ? `OVER by ${over}` : over === 0 ? "OK (exactly at budget)" : `spare ${-over}`}`);
// PoB's own estimate uses the next act's level floor; print it as a second opinion.
let a = 1, need = 0;
while (a < 11) { a++; need = Math.min(Math.max(normal + 1 - ACTS[a][1] - (a > 2 ? extra : 0), ACTS[a][0]), 100); if (need <= (ACTS[a + 1]?.[0] ?? 100)) break; }
console.log(`  PoB EstimatePlayerProgress: required level ${need}, act ${a} (books are included there)`);
if (ceiling) console.log(`  ceiling mode: ${over === 0 ? "OK (exactly at budget)" : over > 0 ? `OVER by ${over}` : `spare ${-over} (ceiling requires 0)`}`);
process.exit(over > 0 || (ceiling && over !== 0) ? 1 : 0);
