import fs from "node:fs";
const G = JSON.parse(fs.readFileSync("tools/data/gemlevels.json","utf8"));
const names = Object.keys(G).filter(n=>!/Support/.test(n));
const bases = ["Lightning Tendrils","Crackling Lance","Lightning Conduit","Divine Ire","Storm Call","Shock Nova","Storm Burst","Galvanic Field","Orb of Storms","Lightning Spire Trap","Stormblast Mine","Ball Lightning","Arc","Spark","Lightning Trap","Vaal Storm Call","Vaal Arc","Vaal Spark"];
for (const b of bases) {
  const hits = names.filter(n=>n===b || n.startsWith(b+" ") || n===("Vaal "+b));
  if (hits.length) console.log(hits.join(" | "));
}
