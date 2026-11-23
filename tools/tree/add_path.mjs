// Add a passive path (+ optional mastery effect) to a build, then save; trimming back is done by trim_tree.mjs with KEEP.
//   node add_path.mjs <in.xml> <out.xml> <node,node,...> [masteryNode:effect]
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const [inF, outF, path, mast] = process.argv.slice(2);
const xml = fs.readFileSync(inF, "utf8");
// A merged leveling guide has one <Spec> per stage: use the build's activeSpec, not the first one.
const allSpecs = [...xml.matchAll(/<Spec [^>]*>/g)].map((m) => m[0]);
const activeSpec = Number((xml.match(/<Tree [^>]*activeSpec="(\d+)"/) || [])[1] || 1);
const spec = allSpecs[activeSpec - 1] || allSpecs[0];
const nodes = spec.match(/nodes="([^"]*)"/)[1].split(",").filter(Boolean);
const me = Object.fromEntries([...((spec.match(/masteryEffects="([^"]*)"/) || [])[1] || "").matchAll(/\{(\d+),(\d+)\}/g)].map((m) => [m[1], Number(m[2])]));
if (mast) { const [n, e] = mast.split(":"); me[n] = Number(e); }
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(inF) });
const asc = Number((spec.match(/ascendClassId="(\d+)"/) || [])[1] || 0);
const cls = Number((spec.match(/classId="(\d+)"/) || [])[1] || 5);
const secondary = Number((spec.match(/secondaryAscendClassId="(\d+)"/) || [])[1] || 0);
console.log((await pob.call("lua_set_tree", { nodes: [...new Set([...nodes, ...path.split(",")])], classId: cls, ascendClassId: asc, secondaryAscendClassId: secondary, masteryEffects: me })).slice(0, 80));
console.log(await pob.call("lua_save_build", { build_name: bn(outF), overwrite: true }));
pob.close(); process.exit(0);
