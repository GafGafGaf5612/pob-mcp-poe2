// Add clear / movement socket groups to stage builds (gem levels by character level); optionally replace the main group.
//   node add_groups.mjs <spec.json>   spec: {"in.xml": {"out": "x.xml", "main": [gems]?, "groups": [{label, slot, gems:[...]}]}}
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { gemLevel } from "./stage.mjs";
import { bn } from "../lib/paths.mjs";
const S = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const pob = await connect();
for (const [f, s] of Object.entries(S)) {
  const L = Number(fs.readFileSync(f, "utf8").match(/<Build [^>]*level="(\d+)"/)[1]);
  await pob.call("lua_load_build", { build_name: bn(f) });
  if (s.main) {
    const cur = (await pob.call("get_skill_setup", { main_only: false })).split("**Group 1")[1]?.split("**Group")[0] || "";
    const n = [...cur.matchAll(/^\s+\d+\. /gm)].length;
    for (let i = n; i >= 1; i--) await pob.call("remove_gem", { group_index: 1, gem_index: i });
    for (const gm of s.main) await pob.call("add_gem", { group_index: 1, gem_name: gm, level: gemLevel(gm, L), quality: 0 });
  }
  for (const grp of s.groups) {
    const gi = (await pob.call("get_skill_setup", { main_only: false })).split("**Group ").length;
    await pob.call("create_socket_group", { label: grp.label, slot: grp.slot, enabled: true, include_in_full_dps: false });
    for (const gm of grp.gems) { const r = await pob.call("add_gem", { group_index: gi, gem_name: gm, level: gemLevel(gm, L), quality: 0 }); if (/error|not found/i.test(r)) console.log("!!", f, gm, r.slice(0, 80)); }
  }
  await pob.call("set_main_skill", { group_index: "main" });
  console.log(f, "->", s.out, (await pob.call("lua_save_build", { build_name: bn(s.out), overwrite: true })).slice(0, 40));
}
pob.close(); process.exit(0);
