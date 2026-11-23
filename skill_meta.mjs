import fs from "node:fs";
const t = fs.readFileSync("E:/pob-mcp/PathOfBuilding/src/Data/Skills/act_int.lua","utf8");
for (const name of ["DivineIre","CracklingLance","LightningConduit","StormBrand","LightningTendrils","BallLightning","StormCall","GalvanicField"]) {
  const i = t.indexOf('skills["'+name+'"]');
  if (i<0) { console.log(name, "not found"); continue; }
  const seg = t.slice(i, i+900);
  const nm = (seg.match(/name = "([^"]*)"/)||[])[1];
  const eff = (seg.match(/baseEffectiveness = ([-\d.]+)/)||[])[1];
  const inc = (seg.match(/incrementalEffectiveness = ([-\d.]+)/)||[])[1];
  console.log(name.padEnd(22), "|", nm, "| baseEff", eff, "inc", inc);
}
