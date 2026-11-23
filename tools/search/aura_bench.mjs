// Greedy aura / herald / curse bench: each candidate is its own socket group in a free socket; kept only if
// mana stays sustainable (ManaUnreserved >= main skill cost) and the score ln(DPS)+w*ln(EHP) goes up.
//   node aura_bench.mjs <in.xml> <out.xml> [w=0.5]
import { connect } from "../lib/pobmcp.mjs";
import { num } from "../lib/gemlab.mjs";
import { bn } from "../lib/paths.mjs";
const [inF, outF, wStr = "0.5"] = process.argv.slice(2);
const W = Number(wStr);
const CANDS = ["Zealotry", "Discipline", "Wrath", "Hatred", "Anger", "Pride", "Precision", "Haste", "Grace", "Determination", "Purity of Elements", "Purity of Ice", "Purity of Lightning",
  "Herald of Ice", "Herald of Thunder", "Herald of Purity", "Herald of Ash", "Assassin's Mark", "Sniper's Mark", "Warlord's Mark", "Vulnerability",
  "Elemental Weakness", "Frostbite", "Conductivity", "Flammability", "Despair", "War Banner", "Dread Banner", "Defiance Banner", "Arctic Armour", "Vitality", "Clarity"];
const FREE = [["Gloves", 4], ["Boots", 3], ["Helmet", 4]]; // AL staff sockets stay for later; one boots socket for movement // one boots socket stays for a movement skill
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(inF) });
async function m() {
  const a = await pob.call("lua_get_stats", { category: "all" });
  const f = await pob.call("export_full_stats", { filter: "ManaCost" }); const cost = Number((f.match(/"ManaCost": ([\d.]+)/) || [])[1] ?? 0);
  const dd = await pob.call("lua_get_stats", { category: "defense" });
  return { dps: num(a, "CombinedDPS"), ehp: num(dd, "TotalEHP"), mana: num(a, "ManaUnreserved"), cost };
}
async function groups() { const s = await pob.call("get_skill_setup", { main_only: false }); return [...s.matchAll(/\*\*Group (\d+)/g)].length; }
let cur = await m();
console.log(`start DPS ${(cur.dps / 1e6).toFixed(3)}M EHP ${Math.round(cur.ehp)} mana free ${cur.mana}`);
const used = [];
let slotIdx = 0, inSlot = 0;
while (slotIdx < FREE.length) {
  const [slot] = FREE[slotIdx];
  let best = null;
  for (const c of CANDS.filter((c) => !used.includes(c))) {
    await pob.call("create_socket_group", { label: c, slot, enabled: true });
    const g = await groups();
    const a = await pob.call("add_gem", { group_index: g, gem_name: c, level: 20, quality: 20 });
    if (/error|not found|unknown/i.test(a)) { await pob.call("remove_skill", { group_index: g }); continue; }
    await pob.call("set_main_skill", { group_index: "main" });
    const s = await m();
    await pob.call("remove_skill", { group_index: g });
    await pob.call("set_main_skill", { group_index: "main" });
    if (!(s.mana >= Math.max(30, s.cost))) continue; // one cast of the main skill must stay payable
    const sc = Math.log(s.dps / cur.dps) + W * Math.log(s.ehp / cur.ehp);
    if (!best || sc > best.sc) best = { c, sc, ...s };
  }
  if (!best || best.sc <= 0.005) break;
  await pob.call("create_socket_group", { label: best.c, slot, enabled: true });
  await pob.call("add_gem", { group_index: await groups(), gem_name: best.c, level: 20, quality: 20 });
  await pob.call("set_main_skill", { group_index: "main" });
  used.push(best.c);
  cur = await m();
  console.log(`+ ${best.c.padEnd(20)} in ${slot.padEnd(9)} DPS ${(cur.dps / 1e6).toFixed(3)}M EHP ${Math.round(cur.ehp)} mana free ${cur.mana} (score +${best.sc.toFixed(3)})`);
  if (++inSlot >= FREE[slotIdx][1]) { slotIdx++; inSlot = 0; }
}
console.log(await pob.call("lua_save_build", { build_name: bn(outF), overwrite: true }));
pob.close(); process.exit(0);
