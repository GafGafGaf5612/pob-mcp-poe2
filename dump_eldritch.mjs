import fs from "node:fs";
const t = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/Data/ModEldritch.lua","utf8");
const lines = t.split("\n");
for (let i=0;i<lines.length;i++) {
  const l = lines[i];
  const m = l.match(/\["([^"]+)"\] = \{ type = "(Exarch|Eater)".*$/);
  if (!m) continue;
  const wk = (l.match(/weightKey = \{([^}]*)\}/)||[])[1]||"";
  if (!/helmet|gloves|boots/.test(wk)) continue;
  // the mod text is the first quoted string after group/level? print the whole line trimmed
  const text = (l.match(/"([^"]*%[^"]*)"/)||[])[1] || (l.match(/"(.*?)"/g)||[]).slice(1).join(" | ");
  console.log(m[2].padEnd(6), "|", wk.replace(/"/g,"").trim().padEnd(60), "|", m[1], "|", text);
}
