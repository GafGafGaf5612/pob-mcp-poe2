// Add a clear link (3-4L) and a movement skill to a build. Single-target main skills get a real clear skill;
// skills that already have Area/Projectile/Chain keep their main skill for clear. The movement skill follows the weapon:
// Shield Charge with a shield, Leap Slam with a staff/mace/axe/sword, Dash otherwise.
//   node tools/search/clear_move.mjs <in.xml> <out.xml> <skill.json|skill_catalog.json> <skillName>
import fs from "node:fs";
import { pathToFileURL } from "node:url";
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";

function clearFor(skill) {
  const t = (skill.tagString || "").toLowerCase();
  if (/area|projectile|chain|minion|mine|trap|totem|brand/.test(t)) return null; // main skill clears
  const w = (skill.weaponTypes || []).map((x) => x.toLowerCase());
  if (w.some((x) => /sword|axe/.test(x))) return { gem: "Cleave", supports: ["Melee Physical Damage", "Pulverise", "Increased Area of Effect"] };
  if (w.some((x) => /mace/.test(x))) return { gem: "Ground Slam", supports: ["Melee Physical Damage", "Pulverise", "Increased Area of Effect"] };
  if (w.some((x) => /staff/.test(x))) return { gem: "Sweep", supports: ["Melee Physical Damage", "Pulverise", "Increased Area of Effect"] };
  return null;
}

function moveFor(skill) {
  const w = (skill.weaponTypes || []).map((x) => x.toLowerCase());
  if (skill.isAttack && w.some((x) => /sword|axe|mace|staff|sceptre/.test(x))) return { gem: "Leap Slam", support: "Faster Attacks" };
  if (!skill.isAttack && w.length === 0) return { gem: "Dash", support: "Faster Casting" };
  return { gem: "Dash", support: "Faster Casting" };
}

export async function addClearMove(pob, { build, out, skill }) {
  await pob.call("lua_load_build", { build_name: bn(build) });
  const setup = await pob.call("get_skill_setup", { main_only: false });
  const groups = [...setup.matchAll(/\*\*Group (\d+)/g)].map((m) => Number(m[1]));
  const hasClear = /Label: Clear/.test(setup);
  const hasMove = /Label: Move/.test(setup);
  const clear = clearFor(skill);
  if (clear && !hasClear) {
    const gi = groups.length + 1;
    await pob.call("create_socket_group", { label: "Clear", slot: "Gloves", include_in_full_dps: false });
    await pob.call("add_gem", { group_index: gi, gem_name: clear.gem, level: 20, quality: 0 });
    for (const s of clear.supports) await pob.call("add_gem", { group_index: gi, gem_name: s, level: 20, quality: 0 });
  }
  const mv = moveFor(skill);
  if (!hasMove) {
    const gi = groups.length + (clear && !hasClear ? 2 : 1);
    await pob.call("create_socket_group", { label: "Move", slot: "Boots", include_in_full_dps: false });
    // Movement gems at level 1: movement speed does not scale with gem level, and level-20 gems add
    // attribute requirements (Dash needs 155 Dex at 20) that make otherwise legal builds unusable.
    await pob.call("add_gem", { group_index: gi, gem_name: mv.gem, level: 1, quality: 0 });
    await pob.call("add_gem", { group_index: gi, gem_name: mv.support, level: 1, quality: 0 });
  }
  await pob.call("lua_save_build", { build_name: bn(out), overwrite: true });
  return { clear: clear?.gem || "main", move: mv.gem };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [inF, outF, skillFile, skillName] = process.argv.slice(2);
  const raw = JSON.parse(fs.readFileSync(skillFile, "utf8"));
  const skill = Array.isArray(raw) ? raw.find((x) => x.name === skillName) : (raw.skills || []).find((x) => x.name === skillName) || raw;
  const pob = await connect();
  console.log(await addClearMove(pob, { build: inF, out: outF, skill }));
  pob.close();
  process.exit(0);
}
