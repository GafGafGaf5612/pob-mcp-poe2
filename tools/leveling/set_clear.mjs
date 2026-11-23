// Set the "Clear" link of stage builds to the chosen 360/130-degree clear (gem levels by character level); adds the group if missing.
//   node set_clear.mjs <spec.json>   spec: {"in.xml": {"out": "x.xml", "slot": "Helmet", "gems": [...]}}
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { gemLevel } from "./stage.mjs";
import { bn } from "../lib/paths.mjs";
const S = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const pob = await connect();
for (const [f, s] of Object.entries(S)) {
  const L = Number(fs.readFileSync(f, "utf8").match(/<Build [^>]*level="(\d+)"/)[1]);
  await pob.call("lua_load_build", { build_name: bn(f) });
  const setup = await pob.call("get_skill_setup", { main_only: false });
  const blk = setup.split("**Group ").slice(1).find((b) => /^Clear/.test((b.match(/Label: ([^\n]+)/) || [, ""])[1].trim()));
  let gi;
  if (blk) { gi = Number(blk.match(/^(\d+)/)[1]); for (let i = [...blk.matchAll(/^\s+\d+\. /gm)].length; i >= 1; i--) await pob.call("remove_gem", { group_index: gi, gem_index: i }); }
  else { gi = setup.split("**Group ").length; await pob.call("create_socket_group", { label: "Clear 360", slot: s.slot, enabled: true, include_in_full_dps: false }); }
  for (const gm of s.gems) await pob.call("add_gem", { group_index: gi, gem_name: gm, level: s.final ? 20 : gemLevel(gm, L), quality: 0 });
  await pob.call("set_main_skill", { group_index: "main" });
  console.log(f, "->", s.out, (await pob.call("lua_save_build", { build_name: bn(s.out), overwrite: true })).slice(0, 30));
}
pob.close(); process.exit(0);
