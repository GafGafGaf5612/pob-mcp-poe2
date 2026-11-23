// Replace the gems of the group labelled "Clear" in a build and save under a new name.
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const [inF, outF, ...gems] = process.argv.slice(2);
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(inF) });
const s = await pob.call("get_skill_setup", { main_only: false });
const blk = s.split("**Group ").slice(1).find((b) => /^Clear/.test((b.match(/Label: ([^\n]+)/) || [, ""])[1].trim()));
const gi = Number(blk.match(/^(\d+)/)[1]);
for (let i = [...blk.matchAll(/^\s+\d+\. /gm)].length; i >= 1; i--) await pob.call("remove_gem", { group_index: gi, gem_index: i });
for (const gm of gems) await pob.call("add_gem", { group_index: gi, gem_name: gm, level: 20, quality: 0 });
await pob.call("set_main_skill", { group_index: "main" });
console.log(await pob.call("lua_save_build", { build_name: bn(outF), overwrite: true }));
pob.close(); process.exit(0);
