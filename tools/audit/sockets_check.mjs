// Buildability: gems per slot (enabled socket groups) vs sockets / largest link group of the equipped item.
//   node sockets_check.mjs <build.xml>
import fs from "node:fs";
const x = fs.readFileSync(process.argv[2], "utf8");
const items = {};
for (const m of x.matchAll(/<Item id="(\d+)"[^>]*>([\s\S]*?)<\/Item>/g)) items[m[1]] = m[2];
const active = (x.match(/<ItemSet [^>]*id="(\d+)"/) || [])[1];
const setId = (x.match(/activeItemSet="(\d+)"/) || [])[1] || active;
const set = x.match(new RegExp(`<ItemSet [^>]*id="${setId}"[^>]*>([\\s\\S]*?)</ItemSet>`))?.[1] || x;
const slotItem = {};
for (const m of set.matchAll(/<Slot [^>]*name="([^"]+)"[^>]*itemId="(\d+)"/g)) slotItem[m[1]] = m[2];
for (const m of set.matchAll(/<Slot [^>]*itemId="(\d+)"[^>]*name="([^"]+)"/g)) slotItem[m[2]] ??= m[1];
// Only the active skill set: a merged leveling guide has one SkillSet per stage, and summing all of
// them reports the whole guide's gems against one stage's sockets.
const activeSkills = (x.match(/<Skills [^>]*activeSkillSet="(\d+)"/) || [])[1];
const skills = activeSkills
  ? (x.match(new RegExp(`<SkillSet [^>]*id="${activeSkills}"[^>]*>([\\s\\S]*?)</SkillSet>`))?.[1] || x)
  : x;
const need = {};
for (const m of skills.matchAll(/<Skill ([^>]*)>([\s\S]*?)<\/Skill>/g)) {
  const slot = (m[1].match(/slot="([^"]*)"/) || [])[1]; if (!slot || /enabled="false"/.test(m[1])) continue;
  const gems = [...m[2].matchAll(/<Gem [^>]*nameSpec="([^"]*)"[^>]*>/g)].filter((g) => !/enabled="false"/.test(g[0])).map((g) => g[1]);
  (need[slot] ||= []).push(gems);
}
let bad = 0;
for (const [slot, groups] of Object.entries(need)) {
  const it = items[slotItem[slot]] || "";
  const name = it.split("\n").map((l) => l.trim()).filter(Boolean).slice(1, 3).join(" ");
  const sock = (it.match(/Sockets: ([^\n]*)/) || [])[1]?.trim() || "";
  const total = sock ? sock.split(/[- ]/).filter(Boolean).length : 0;
  const maxLink = sock ? Math.max(...sock.split(" ").map((g) => g.split("-").length)) : 0;
  const gems = groups.reduce((a, g) => a + g.length, 0), link = Math.max(...groups.map((g) => g.length));
  const ok = gems <= total && link <= maxLink;
  if (!ok) bad++;
  console.log(`${ok ? "OK " : "BAD"} ${slot.padEnd(12)} gems ${gems} (largest link ${link}) | item "${name}" sockets ${sock || "none"}`);
}
process.exit(bad ? 1 : 0);
