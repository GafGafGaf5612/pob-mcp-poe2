import fs from "node:fs";
const t = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/Data/ModEldritch.lua","utf8");
const lines = t.split("\n");
const rows=[];
for (const l of lines) {
  const m = l.match(/\["([^"]+)"\] = \{ type = "(Exarch|Eater)", affix = "", "([^"]*)"/);
  if (!m) continue;
  const wk = (l.match(/weightKey = \{([^}]*)\}/)||[])[1]||"";
  const slot = /helmet/.test(wk)?"helmet":/gloves/.test(wk)?"gloves":/boots/.test(wk)?"boots":null;
  if (!slot) continue;
  const tier = Number((m[1].match(/EldritchImplicit(\d)/)||[])[1]||0);
  rows.push({type:m[2],slot,text:m[3],tier,key:m[1]});
}
for (const slot of ["helmet","gloves","boots"]) for (const type of ["Exarch","Eater"]) {
  const rr=rows.filter(r=>r.slot===slot&&r.type===type);
  // group by text with tier number removed, show max tier
  const map=new Map();
  for (const r of rr) { const key=r.text.replace(/\([\d-]+\)/g,"#").replace(/[\d.]+/g,"#"); if(!map.has(key)||r.tier>map.get(key).tier) map.set(key,r); }
  console.log(`\n== ${slot} ${type} (${rr.length} entries)`);
  for (const r of [...map.values()].sort((a,b)=>b.tier-a.tier)) console.log(` t${r.tier} | ${r.text}`);
}
