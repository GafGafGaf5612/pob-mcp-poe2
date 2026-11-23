import fs from "node:fs";
const T = JSON.parse(fs.readFileSync("tools/data/tree330.json","utf8"));
console.log(JSON.stringify(T[7960],null,1));
console.log("55190",JSON.stringify(T[55190]));
