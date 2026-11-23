import fs from "node:fs";
const A = JSON.parse(fs.readFileSync("client-data/3_30/ActiveSkills.json","utf8"));
const arr = Array.isArray(A) ? A : Object.values(A);
for (const e of arr) if (/heraldofthunder/i.test(JSON.stringify(e))) console.log(JSON.stringify(e));
