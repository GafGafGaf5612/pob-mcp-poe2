import fs from "node:fs";
const xml = fs.readFileSync("builds/2026-11-22_minipigi2-300div/best95.xml","utf8");
const items = [...xml.matchAll(/<Item id="(\d+)">([\s\S]*?)<\/Item>/g)];
for (const m of items) { const t=m[2].replace(/<[^>]+>/g,"").trim(); if (/Hypnotic Visage|Ghoul Paw|Eagle Span/.test(t)) { fs.writeFileSync("builds/2026-11-22_minipigi2-300div/item_"+m[1]+".txt", t); console.log("saved item_"+m[1]); } }
