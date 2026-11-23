import fs from "node:fs";
const G = JSON.parse(fs.readFileSync("client-data/3_30/GrantedEffects.json","utf8"));
const g = (Array.isArray(G)?G:Object.values(G)).find(x=>x.Id==="HeraldOfThunder");
console.log(JSON.stringify(g,null,1));
const S = JSON.parse(fs.readFileSync("client-data/3_30/GrantedEffectStatSets.json","utf8"));
const sets = Array.isArray(S)?S:Object.values(S);
for (const idx of [g.StatSet1, g.StatSet2, g.StatSet3, g.StatSet4, g.StatSet5].filter(Boolean)) {
  const s = sets.find(x=>x._index===idx);
  console.log("=== statset", idx, s && s.Id);
  console.log(JSON.stringify(s && {ConstantStats:s.ConstantStats, ImplicitStats:s.ImplicitStats, BaseEffectiveness:s.BaseEffectiveness}).slice(0,900));
}
