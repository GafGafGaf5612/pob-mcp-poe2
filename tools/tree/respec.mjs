// Respec optimizer: trim N weakest points, regrow N best (both valued by PoB), repeat; reports regret cost.
//   node respec.mjs <in.xml> <out.xml> <mainPoints> <N> <rounds> [lifeW=0.5]
import { execFileSync } from "node:child_process";
import { TOOLS } from "../lib/paths.mjs";
import fs from "node:fs";
const [inF, outF, pts, N, rounds, w = "0.5"] = process.argv.slice(2);
const nodesOf = (f) => new Set((fs.readFileSync(f, "utf8").match(/<Spec [^>]*nodes="([^"]*)"/) || [])[1].split(","));
const orig = nodesOf(inF);
let cur = inF;
for (let r = 1; r <= Number(rounds); r++) {
  const t = `respec_r${r}_trim.xml`, g = `respec_r${r}_grow.xml`;
  console.log(`--- round ${r}: trim ${N}`);
  console.log(execFileSync("node", [TOOLS + "/tree/trim_tree.mjs", cur, t, N, "", w], { encoding: "utf8", env: { ...process.env, KEEP: process.env.KEEP || "" } }).split("\n").slice(-3).join("\n"));
  console.log(`--- round ${r}: grow back to ${pts}`);
  console.log(execFileSync("node", [TOOLS + "/tree/grow_tree.mjs", t, g, pts, w, "5"], { encoding: "utf8" }).split("\n").filter((l) => l.startsWith("+") || l.startsWith("start") || /no positive/.test(l)).join("\n"));
  cur = g;
}
fs.copyFileSync(cur, outF);
const fin = nodesOf(outF);
const removed = [...orig].filter((n) => !fin.has(n)).length, added = [...fin].filter((n) => !orig.has(n)).length;
console.log(`regrets needed ≈ ${removed} (removed ${removed}, added ${added})`);
