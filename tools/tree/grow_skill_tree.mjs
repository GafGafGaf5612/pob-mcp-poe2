// Skill-aware tree growth: forbids nodes whose stats need a weapon/mechanic this skill does not use,
// then delegates to grow_tree.mjs. This stops "Staff Block" on a sword build and minion nodes on a spell.
//   node tools/tree/grow_skill_tree.mjs <in.xml> <out.xml> <skill.json|skill_catalog.json> <skillName> [points] [w] [depth]
import fs from "node:fs";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { pathToFileURL } from "node:url";
import path from "node:path";
import { data } from "../lib/paths.mjs";

const T = JSON.parse(fs.readFileSync(data("tree330_stats.json"), "utf8"));
const WEAPONS = ["claw", "dagger", "one handed axe", "one handed mace", "one handed sword", "sceptre", "staff", "bow", "wand", "thrusting one handed sword", "two handed axe", "two handed mace", "two handed sword"];

function forbidden(skill, weaponOverride = "") {
  const w = weaponOverride ? [weaponOverride.toLowerCase()] : (skill.weaponTypes || []).map((x) => x.toLowerCase());
  const text = (n) => `${n.name || ""} ${(n.stats || []).join(" ")}`.toLowerCase();
  const isMinion = !!skill.isMinion;
  const isSpell = !!skill.isSpell && !skill.isAttack;
  const twoH = w.some((x) => x.startsWith("two handed"));
  const hasShield = w.length === 0 && !skill.isAttack ? false : true; // spells/attacks may use a shield; offhand is checked by PoB
  const out = new Set();
  for (const [id, n] of Object.entries(T)) {
    const s = text(n);
    if (!isMinion && /minion damage|minion life|minion attack|minion cast|minions have/.test(s)) { out.add(id); continue; }
    if (isMinion && /(your|you have|spell damage|attack damage|critical strike chance for attacks)/.test(s) && !/minion/.test(s)) { out.add(id); continue; }
    if (isSpell && /(sword|axe|mace|claw|dagger|bow|wand|staff).*(damage|attack speed|accuracy|critical)/.test(s)) { out.add(id); continue; }
    if (skill.isAttack) {
      if (!twoH && /two handed/.test(s)) { out.add(id); continue; }
      if (twoH && /shield|dual wield|one handed/.test(s)) { out.add(id); continue; }
      const used = WEAPONS.filter((x) => w.includes(x));
      if (used.length) {
        const bad = WEAPONS.filter((x) => !w.includes(x) && x !== "shield" && new RegExp(`${x}.*(damage|attack speed|accuracy|critical)`).test(s));
        if (bad.length) { out.add(id); continue; }
      }
    }
  }
  return out;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [inF, outF, skillFile, skillName, pts = "108", w = "0.3", depth = "6"] = process.argv.slice(2);
  const raw = JSON.parse(fs.readFileSync(skillFile, "utf8"));
  const skill = Array.isArray(raw) ? raw.find((x) => x.name === skillName) : (raw.skills || []).find((x) => x.name === skillName) || raw;
  if (!skill) throw new Error(`skill not found: ${skillName}`);
  const forbid = forbidden(skill, process.env.WEAPON || "");
  const r = spawnSync(process.execPath, ["tools/tree/grow_tree.mjs", inF, outF, pts, w, depth], {
    cwd: path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../.."),
    env: { ...process.env, FORBID: [...forbid].join(",") },
    encoding: "utf8",
    timeout: 60 * 60 * 1000,
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.stdout) process.stdout.write(r.stdout);
  if (r.stderr) process.stderr.write(r.stderr);
  if (r.status !== 0) process.exit(r.status || 1);
  console.error(`forbidden ${forbid.size} nodes for ${skill.name}`);
}
