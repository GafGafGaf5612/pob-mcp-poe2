import fs from "node:fs";
const T = JSON.parse(fs.readFileSync("tools/data/tree330.json","utf8"));
for (const [id,n] of Object.entries(T)) if (n.name==="Roiling Tempest" || n.name==="Elemental Overload" || n.name==="Mind Over Matter") console.log(id, n.name, "|", (n.stats||[]).join(" / "), "| asc", n.asc, "| keystone", n.keystone);
