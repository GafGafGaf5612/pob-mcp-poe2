import fs from "node:fs";
const T = JSON.parse(fs.readFileSync("tools/data/tree330.json","utf8"));
const asc = new Map();
for (const [id,n] of Object.entries(T)) if (n.asc) { if(!asc.has(n.asc)) asc.set(n.asc,[]); asc.get(n.asc).push({id,name:n.name}); }
for (const [name,nodes] of asc) console.log(name, "|", nodes.map(x=>x.name).join(", ").slice(0,300));
