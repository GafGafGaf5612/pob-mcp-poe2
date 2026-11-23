import fs from "node:fs";
const T = JSON.parse(fs.readFileSync("tools/data/tree330.json","utf8"));
const want=["Illuminated Devotion","Divine Guidance","Conviction of Power","Sanctuary of Thought","Arcane Blessing","Esh of the Storm","Huntleader","The King's Might","Sinner Saint","Nameless Bloodline"];
for (const [id,n] of Object.entries(T)) if (want.includes(n.name)) console.log(id, n.name, "| asc", n.asc);
