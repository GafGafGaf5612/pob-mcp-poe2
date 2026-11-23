// Skill catalog: every active, non-Vaal gem that can be a main skill, plus its PoB skill metadata.
//   node tools/search/skill_catalog.mjs [out.json]
// Source: Data/Gems.lua (gem tags / requirements) + Data/Skills/act_*.lua, other.lua, minion.lua (types / weapons / flags).
// Exclusion is explicit and reported: curses, guards, warcries, stances, banners, links, pure auras.
// Movement and hybrid skills are kept (Cyclone, Flicker Strike, Charged Dash, Leap Slam, Shield Charge, ...).
import fs from "node:fs";
import path from "node:path";
import { POB_SRC, pobSrc } from "../lib/pobsrc.mjs";
import { dataOut } from "../lib/paths.mjs";

const OUT = process.argv[2] || dataOut("skill_catalog.json");
const GEMS = fs.readFileSync(pobSrc("Data/Gems.lua"), "utf8");

function parseGems(text) {
  const re = /\["(Metadata\/Items\/Gems\/[^"]+)"\] = \{([\s\S]*?)(?=\n\t\["Metadata\/Items\/Gems\/|\n\};)/g;
  const out = [];
  let m;
  while ((m = re.exec(text))) {
    const body = m[2];
    const str = (k) => (body.match(new RegExp(`^\\s*${k} = "([^"]*)"`, "m")) || [])[1] ?? null;
    const num = (k) => Number((body.match(new RegExp(`^\\s*${k} = (\\d+)`, "m")) || [])[1] ?? 0);
    const tagString = str("tagString") || "";
    out.push({
      key: m[1],
      name: str("name"),
      baseTypeName: str("baseTypeName"),
      variantId: str("variantId"),
      grantedEffectId: str("grantedEffectId"),
      secondaryGrantedEffectId: str("secondaryGrantedEffectId"),
      tagString,
      reqStr: num("reqStr"),
      reqDex: num("reqDex"),
      reqInt: num("reqInt"),
      naturalMaxLevel: num("naturalMaxLevel"),
      vaal: /vaalGem = true/.test(body),
      active: /grants_active_skill = true/.test(body),
      support: /(^|,\s*)Support\b/i.test(tagString),
    });
  }
  return out;
}

function parseSkills() {
  const files = ["act_str.lua", "act_dex.lua", "act_int.lua", "other.lua", "minion.lua"];
  const out = new Map();
  const re = /^\s*skills\["([^"]+)"\] = \{([\s\S]*?)^\}/gm;
  for (const f of files) {
    const text = fs.readFileSync(pobSrc("Data/Skills", f), "utf8");
    let m;
    while ((m = re.exec(text))) {
      const id = m[1];
      const body = m[2];
      const name = (body.match(/^\s*name = "([^"]+)"/m) || [])[1] || id;
      const types = [...new Set([...body.matchAll(/SkillType\.(\w+)/g)].map((x) => x[1]))];
      const weaponBlock = (body.match(/weaponTypes = \{([\s\S]*?)\}/) || [])[1] || "";
      const weapons = [...weaponBlock.matchAll(/\["([^"]+)"\] = true/g)].map((x) => x[1]);
      const flagBlock = (body.match(/baseFlags = \{([\s\S]*?)\}/) || [])[1] || "";
      const flags = [...flagBlock.matchAll(/(\w+) = true/g)].map((x) => x[1]);
      const minionBlock = (body.match(/minionList = \{([\s\S]*?)\}/) || [])[1] || "";
      const minions = [...minionBlock.matchAll(/"([^"]+)"/g)].map((x) => x[1]);
      const statText = ["stats", "constantStats", "qualityStats"].map((k) => (body.match(new RegExp(`${k} = \\{([\\s\\S]*?)\\n\\t\\}`)) || [])[1] || "").join(" ");
      const stats = [...new Set([...statText.matchAll(/"([a-z0-9_+%]+)"/g)].map((x) => x[1]))];
      const levels = [...body.matchAll(/\[(\d+)\] = \{/g)].map((x) => Number(x[1]));
      out.set(id, { id, name, file: f, types, weapons, flags, minions, stats, maxLevel: levels.length ? Math.max(...levels) : 0 });
    }
  }
  return out;
}

const gems = parseGems(GEMS);
const skills = parseSkills();
const norm = (s) => s.toLowerCase().replace(/[^a-z]/g, "");
const excluded = [];
const kept = [];
for (const g of gems) {
  if (!g.active) { excluded.push({ name: g.name, reason: "not-active" }); continue; }
  if (g.vaal) { excluded.push({ name: g.name, reason: "vaal" }); continue; }
  if (g.support) { excluded.push({ name: g.name, reason: "support" }); continue; }
  const t = norm(g.tagString);
  if (/curse|guard|warcry|stance|banner|link/.test(t)) { excluded.push({ name: g.name, reason: "utility-tag" }); continue; }
  if (t.includes("aura") && !/minion|herald|damage|burning|mine|trap|totem|brand|projectile|attack/.test(t)) { excluded.push({ name: g.name, reason: "pure-aura" }); continue; }
  const sk = skills.get(g.grantedEffectId) || skills.get(g.variantId) || skills.get(g.secondaryGrantedEffectId) || null;
  kept.push({
    ...g,
    tags: g.tagString.split(",").map((s) => s.trim()).filter(Boolean),
    skill: sk,
    isAttack: /(^|,\s*)Attack\b/i.test(g.tagString) || (!/(^|,\s*)Spell\b/i.test(g.tagString) && !!sk?.types.includes("Attack")),
    isSpell: /(^|,\s*)Spell\b/i.test(g.tagString),
    isMinion: /minion/i.test(g.tagString) || !!sk?.minions.length,
    isTotem: /totem/i.test(g.tagString) || !!sk?.types.includes("Totem"),
    isTrap: /trap/i.test(g.tagString) || !!sk?.types.includes("Trap"),
    isMine: /mine/i.test(g.tagString) || !!sk?.types.includes("Mine"),
    isBrand: /brand/i.test(g.tagString) || !!sk?.types.includes("Brand"),
    isMovement: /movement/i.test(g.tagString),
    isHerald: /herald/i.test(g.tagString),
    isAura: /aura/i.test(g.tagString),
    weaponTypes: sk?.weapons ?? [],
    skillTypes: sk?.types ?? [],
    maxLevel: sk?.maxLevel || g.naturalMaxLevel,
  });
}

const payload = {
  generatedAt: new Date().toISOString(),
  source: POB_SRC,
  counts: { gems: gems.length, kept: kept.length, excluded: excluded.length, excludedByReason: excluded.reduce((a, e) => ((a[e.reason] = (a[e.reason] || 0) + 1), a), {}) },
  skills: kept,
  excluded,
};
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify(payload, null, 1));
console.log(`gems ${gems.length}, skill blocks ${skills.size}, kept ${kept.length}, excluded ${excluded.length}`, payload.counts.excludedByReason);
for (const name of ["Cyclone", "Flicker Strike", "Righteous Fire", "Summon Skeletons", "Fireball", "Double Strike", "Shield Charge", "Leap Slam", "Blink Arrow", "Phase Run"]) {
  const s = kept.find((x) => x.name === name);
  console.log(`${name.padEnd(20)} ${s ? `OK ${s.isAttack ? "attack" : s.isSpell ? "spell" : ""}${s.isMinion ? " minion" : ""}${s.isTotem ? " totem" : ""}${s.isBrand ? " brand" : ""} weapons=${s.weaponTypes.join("|") || "-"}` : "MISSING"}`);
}
console.log("no skill block:", kept.filter((s) => !s.skill).slice(0, 20).map((s) => s.name).join(" | "));
