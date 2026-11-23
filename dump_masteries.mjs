import fs from "node:fs";
const M = Object.values(JSON.parse(fs.readFileSync("tools/data/mast330.json","utf8")));
const T = JSON.parse(fs.readFileSync("tools/data/tree330.json","utf8"));
for (const [node, eff] of [[5726,4119],[13862,64875],[38921,4500]]) {
  const n = T[node];
  let found = null;
  for (const m of M) for (const e of m.effects) if (e.effect===eff) found = {m, e};
  console.log("node", node, n?.name, "| mastery", found?.m.name, "| effect", eff, "|", found?.e.stats);
}
