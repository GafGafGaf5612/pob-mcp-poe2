import fs from "node:fs";
const t = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/TreeData/3_30/tree.lua","utf8");
for (const name of ["Illuminated Devotion","Divine Guidance","Conviction of Power","Sanctuary of Thought","Arcane Blessing","Esh of the Storm","Huntleader","The King's Might","Sinner Saint","Nameless Bloodline","Maximum Life"]) {
  const i = t.indexOf('"name": "'+name+'"');
  if (i<0) { console.log(name, "NOT FOUND"); continue; }
  const start = t.lastIndexOf("[", t.lastIndexOf("]", i)); // rough
  const seg = t.slice(i, i+700);
  const stats = (seg.match(/"stats": \{([\s\S]*?)\n\t\t\t\}/)||[])[1]||"";
  console.log("=== "+name+"\n"+stats.replace(/\n\t+/g," ").replace(/\s+/g," ").slice(0,400));
}
