import fs from "node:fs";
const G = JSON.parse(fs.readFileSync("tools/data/gemlevels.json","utf8"));
const names = Object.keys(G);
const pats = /Lightning|Storm|Spark|Arc|Ball|Divine|Galvanic|Conduit|Tendrils|Call|Thunder|Shock|Nova|Brand|Orb/i;
console.log(names.filter(n=>pats.test(n) && !/Support|Support/i.test(n)).join("\n"));
