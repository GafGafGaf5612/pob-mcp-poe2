import fs from "node:fs";
import { lab } from "../lib/gemlab.mjs";
import {bn } from "../lib/paths.mjs";
const L = await lab();
const best = JSON.parse(fs.readFileSync("bench_stage2.json", "utf8"));
const B = bn(process.argv[2] || "slayer-base.xml"); // the build to check (first argument)
const fmt = (x) => (x / 1e6).toFixed(2) + "M";
for (const b of best.slice(0, 5)) {
  const res = [];
  for (const [label, cfg] of [["as benched", []], ["no Full Life", [["conditionFullLife", false]]], ["no Full Life, trauma 5", [["conditionFullLife", false], ["traumaStacks", 5]]]]) {
    await L.pob.call("lua_load_build", { build_name: B });
    await L.setGroup(4, [b.skill, ...b.supports]);
    for (const [k, v] of cfg) await L.pob.call("set_config", { config_name: k, value: v });
    const s = await L.stats();
    res.push(`${label}: ${fmt(s.combined)}`);
  }
  console.log(`${b.skill.padEnd(32)} ${res.join(" | ")}   [${b.supports.join(", ")}]`);
}
L.pob.close(); process.exit(0);
