// Defensive levers for a final build (greedy, measured in PoB): utility flasks, auras / guard skills in free sockets, swaps of
// existing utility gems. Metric S = mean ln(TotalNumberOfHits) over T16 scenarios — no mods, Savage+Burning+of Exposure,
// Profane+Shocking+of Elemental Weakness — x enemy damage Average / Projectile / Spell, plus the Boss config; main-skill DPS must
// stay >= 75% of the start (map damage is overkill). Greedy gain = dS + 0.3 dlnDPS, stop below 0.01.
//   node def_levers.mjs <in.xml> <out.xml> <levers.json>
// levers.json: [{name, flask: {slot, text}} | {name, group: {label, slot, gems}} | {name, replace: {label, gems}}]
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const [inF, outF, levF] = process.argv.slice(2);
const LEV = JSON.parse(fs.readFileSync(levF, "utf8"));
const TMP = `_def_${outF.replace(".xml", "")}`;
const pob = await connect();
const g = (t, k) => Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? 0);
const SC = [[], ["Savage", "Burning", "of Exposure"], ["Profane", "Shocking", "of Elemental Weakness"]];
const CURSE = { "of Elemental Weakness": "playerCursedWithElementalWeakness" };
async function setMods(mods) {
  const pre = mods.filter((m) => !m.startsWith("of ")), suf = mods.filter((m) => m.startsWith("of ") && !CURSE[m]);
  const cfg = { multiplierMapModTier: "HIGH" };
  for (let i = 1; i <= 4; i++) { cfg[`MapPrefix${i}`] = pre[i - 1] || "NONE"; cfg[`MapSuffix${i}`] = suf[i - 1] || "NONE"; }
  for (const [m, v] of Object.entries(CURSE)) cfg[v] = mods.includes(m) ? 15 : 0;
  for (const [k, v] of Object.entries(cfg)) await pob.call("set_config", { config_name: k, value: v });
}
async function measure(file) {
  await pob.call("lua_load_build", { build_name: bn(file) });
  for (const [k, v] of [["enemyIsBoss", "None"], ["enemyLevel", 83]]) await pob.call("set_config", { config_name: k, value: v });
  await pob.call("set_main_skill", { group_index: "main" });
  let s = 0, n = 0; const det = {};
  for (const mods of SC) {
    await setMods(mods);
    for (const ty of ["Average", "Projectile", "Spell"]) {
      await pob.call("set_config", { config_name: "enemyDamageType", value: ty });
      const h = g(await pob.call("export_full_stats", { filter: "TotalNumberOfHits" }), "TotalNumberOfHits");
      s += Math.log(Math.max(h, 0.01)); n++; det[(mods.join("+") || "none") + "/" + ty] = h;
    }
  }
  await setMods([]); await pob.call("set_config", { config_name: "enemyDamageType", value: "Average" });
  const t = await pob.call("export_full_stats", { filter: "DPS" }) + await pob.call("export_full_stats", { filter: "EHP" }) + await pob.call("export_full_stats", { filter: "Mana" }) + await pob.call("export_full_stats", { filter: "Life" });
  await pob.call("set_config", { config_name: "enemyIsBoss", value: "Boss" });
  const hb = g(await pob.call("export_full_stats", { filter: "TotalNumberOfHits" }), "TotalNumberOfHits");
  s += Math.log(Math.max(hb, 0.01)); n++; det.boss = hb;
  return { S: s / n, dps: g(t, "CombinedDPS"), ehp: g(t, "TotalEHP"), manaFree: g(t, "ManaUnreserved"), life: g(t, "LifeUnreserved") || g(t, "Life"), det };
}
async function apply(base, lev, outName) {
  await pob.call("lua_load_build", { build_name: bn(base) });
  if (lev.flask) {
    let slot = lev.flask.slot;
    if (slot === "auto") { // first empty flask slot of the base build
      const x = fs.readFileSync(base, "utf8");
      slot = ["Flask 1", "Flask 2", "Flask 3", "Flask 4", "Flask 5"].find((sl) => /itemId="0"/.test((x.match(new RegExp(`<Slot [^>]*name="${sl}"[^>]*>`)) || [""])[0]));
      if (!slot) return false;
    }
    await pob.call("add_item", { item_text: lev.flask.text, slot_name: slot });
    await pob.call("toggle_flask", { flask_number: Number(slot.split(" ")[1]), active: true });
  }
  if (lev.group) {
    const gi = (await pob.call("get_skill_setup", { main_only: false })).split("**Group ").length;
    await pob.call("create_socket_group", { label: lev.group.label, slot: lev.group.slot, enabled: true, include_in_full_dps: false });
    for (const gm of lev.group.gems) await pob.call("add_gem", { group_index: gi, gem_name: gm, level: 20, quality: 0 });
  }
  if (lev.replace) {
    const s = await pob.call("get_skill_setup", { main_only: false });
    const blk = s.split("**Group ").slice(1).find((b) => (b.match(/Label: ([^\n]+)/) || [, ""])[1].trim() === lev.replace.label);
    if (!blk) return false;
    const gi = Number(blk.match(/^(\d+)/)[1]), n = [...blk.matchAll(/^\s+\d+\. /gm)].length;
    for (let i = n; i >= 1; i--) await pob.call("remove_gem", { group_index: gi, gem_index: i });
    for (const gm of lev.replace.gems) await pob.call("add_gem", { group_index: gi, gem_name: gm, level: 20, quality: 0 });
  }
  await pob.call("set_main_skill", { group_index: "main" });
  await pob.call("lua_save_build", { build_name: bn(outName), overwrite: true });
  return true;
}
fs.copyFileSync(inF, `${TMP}_acc.xml`);
let cur = await measure(`${TMP}_acc.xml`);
const dps0 = cur.dps, used = new Set(), slotsUsed = new Set();
let groupsAdded = 0;
console.log(`start: S ${cur.S.toFixed(3)} DPS ${Math.round(cur.dps)} EHP ${Math.round(cur.ehp)} mana free ${cur.manaFree} | ${JSON.stringify(Object.fromEntries(Object.entries(cur.det).map(([k, v]) => [k, +v.toFixed(1)])))}`);
const log = [];
for (;;) {
  let best = null;
  for (const lev of LEV) {
    if (used.has(lev.name)) continue;
    const slotKey = lev.flask && lev.flask.slot !== "auto" ? lev.flask.slot : lev.replace ? "replace:" + lev.replace.label : null;
    if (slotKey && slotsUsed.has(slotKey)) continue;
    if (lev.group && groupsAdded >= Number(process.env.MAXGROUPS || 4)) continue;
    if (!(await apply(`${TMP}_acc.xml`, lev, `${TMP}_try.xml`))) continue;
    const m = await measure(`${TMP}_try.xml`);
    const gain = m.S - cur.S + 0.3 * (Math.log(Math.max(m.dps, 1)) - Math.log(Math.max(cur.dps, 1)));
    if (process.env.VERBOSE) console.log(`   ? ${lev.name.padEnd(34)} dS ${(m.S - cur.S).toFixed(3)} DPS x${(m.dps / cur.dps).toFixed(2)} mana ${m.manaFree} ${m.dps < 0.75 * dps0 ? 'DPS<75%' : ''}${m.manaFree < 0 ? ' MANA<0' : ''}`);
    if (m.dps < 0.75 * dps0 || m.manaFree < 0) continue;
    if (!best || gain > best.gain) best = { lev, m, gain, slotKey };
  }
  if (!best || best.gain < 0.01) break;
  await apply(`${TMP}_acc.xml`, best.lev, `${TMP}_acc.xml`);
  used.add(best.lev.name); if (best.slotKey) slotsUsed.add(best.slotKey); if (best.lev.group) groupsAdded++;
  cur = best.m;
  log.push({ name: best.lev.name, S: cur.S, dps: cur.dps, ehp: cur.ehp, det: cur.det });
  console.log(`+ ${best.lev.name.padEnd(28)} S ${cur.S.toFixed(3)} DPS ${Math.round(cur.dps)} EHP ${Math.round(cur.ehp)} mana free ${cur.manaFree} | без модов ${cur.det["none/Average"].toFixed(1)}, стрелы ${cur.det["none/Projectile"].toFixed(1)}, заклинания ${cur.det["none/Spell"].toFixed(1)}, жёсткие ${cur.det["Savage+Burning+of Exposure/Average"].toFixed(1)}, хаос ${cur.det["Profane+Shocking+of Elemental Weakness/Average"].toFixed(1)}, босс ${cur.det.boss.toFixed(1)}`);
}
fs.copyFileSync(`${TMP}_acc.xml`, outF);
fs.writeFileSync(outF.replace(".xml", ".levers.json"), JSON.stringify(log, null, 1));
for (const x of [`${TMP}_acc.xml`, `${TMP}_try.xml`]) if (fs.existsSync(x)) fs.unlinkSync(x);
console.log("saved", outF);
pob.close(); process.exit(0);
