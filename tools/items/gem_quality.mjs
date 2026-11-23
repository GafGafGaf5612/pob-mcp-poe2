// Value of 20% quality per gem: set each gem (except the listed keepers) to quality 0 alone and measure DPS / EHP.
//   node gem_quality.mjs <build.xml>
import { connect } from "../lib/pobmcp.mjs";
import { num } from "../lib/gemlab.mjs";
import { bn } from "../lib/paths.mjs";
const pob = await connect();
const B = bn(process.argv[2]);
await pob.call("lua_load_build", { build_name: B });
const setup = await pob.call("get_skill_setup", { main_only: false });
const gems = [];
for (const blk of setup.split("**Group ").slice(1)) {
  const g = Number(blk.match(/^(\d+)/)[1]);
  for (const m of blk.matchAll(/^\s+(\d+)\. (.+?) \((\d+)\/(\d+)\)/gm)) gems.push({ g, i: Number(m[1]), name: m[2], q: Number(m[4]) });
}
const st = async () => { const a = await pob.call("lua_get_stats", { category: "all" }); return { dps: num(a, "CombinedDPS"), ehp: num(a, "TotalEHP") }; };
const base = await st();
for (const x of gems) {
  if (!x.q) continue;
  await pob.call("set_gem_quality", { group_index: x.g, gem_index: x.i, quality: 0 });
  const s = await st();
  await pob.call("set_gem_quality", { group_index: x.g, gem_index: x.i, quality: x.q });
  console.log(`${x.name.padEnd(36)} q${x.q}->0: DPS ${((s.dps / base.dps - 1) * 100).toFixed(2)}%  EHP ${((s.ehp / base.ehp - 1) * 100).toFixed(2)}%`);
}
pob.close(); process.exit(0);
