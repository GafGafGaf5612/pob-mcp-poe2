// Set gem qualities by name (others untouched) and save:  node set_q.mjs <in.xml> <out.xml> '{"Gem Name":0,...}'
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const [inF, outF, js] = process.argv.slice(2);
const want = JSON.parse(js);
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(inF) });
const setup = await pob.call("get_skill_setup", { main_only: false });
for (const blk of setup.split("**Group ").slice(1)) {
  const g = Number(blk.match(/^(\d+)/)[1]);
  for (const m of blk.matchAll(/^\s+(\d+)\. (.+?) \((\d+)\/(\d+)\)/gm)) if (m[2] in want) await pob.call("set_gem_quality", { group_index: g, gem_index: Number(m[1]), quality: want[m[2]] });
}
console.log(await pob.call("lua_save_build", { build_name: bn(outF), overwrite: true }));
pob.close(); process.exit(0);
