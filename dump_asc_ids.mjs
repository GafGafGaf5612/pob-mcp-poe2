import fs from "node:fs";
const t = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/TreeData/3_30/tree.lua","utf8");
for (const id of [922,60462,25651,29026,40510,6344,35011,21785,47767,9920]) {
  const re = new RegExp("\\["+id+"\\] = \\{","g"); let m;
  if (!(m=re.exec(t))) { console.log(id,"not found"); continue; }
  const seg = t.slice(m.index, m.index+1800);
  const name=(seg.match(/\["name"\] = "([^"]*)"/)||[])[1];
  const statsBlock=(seg.match(/\["stats"\] = \{([\s\S]*?)\n\t\t\t\}/)||[])[1]||"";
  const stats=[...statsBlock.matchAll(/"([^"]*)"/g)].map(x=>x[1]).join(" / ");
  console.log("=== "+id+" "+name+"\n"+stats.slice(0,500));
}
