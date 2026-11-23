import fs from "node:fs";
const t = fs.readFileSync("lua/pob_ops.lua","utf8").split("\n");
for (let i=940;i<1010;i++) console.log((i+1)+": "+t[i]);
