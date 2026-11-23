import fs from "node:fs";
const dir = "E:/pob-mcp/PathOfBuilding/src/Data/Uniques/";
const want = ["Voice of the Storm","Crown of the Inward Eye","Precursor's Emblem","Mageblood","Progenesis","Thread of Hope","Watcher's Eye","Bottled Faith","Uul-Netol's Vow","Ashes of the Stars","Badge of the Brotherhood","Ralakesh's Impatience","Doryani's Prototype","The Annihilating Light"];
for (const f of fs.readdirSync(dir)) {
  const t = fs.readFileSync(dir+f,"utf8");
  for (const w of want) {
    const i = t.indexOf(w);
    if (i>=0) {
      const seg = t.slice(i, i+260);
      const base = seg.split("\n").slice(0,2).join(" | ");
      console.log(w.padEnd(28), f.padEnd(12), base.slice(0,100));
    }
  }
}
