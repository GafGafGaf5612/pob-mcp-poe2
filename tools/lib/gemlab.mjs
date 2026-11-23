// helpers: replace the gems of a socket group and measure
import { connect } from "./pobmcp.mjs";
export const num = (t, k) => { const m = t.match(new RegExp(`\\n${k}: ([-0-9.e+]+)`)); return m ? Number(m[1]) : NaN; };
export async function lab() {
  const pob = await connect();
  async function groupGems(g) {
    const s = await pob.call("get_skill_setup", { main_only: false });
    const blk = s.split(`**Group ${g}`)[1]?.split("**Group")[0] || "";
    return [...blk.matchAll(/^\s+\d+\. (.+?) \(/gm)].map((m) => m[1]);
  }
  async function setGroup(g, gems, levels = {}) {
    const cur = await groupGems(g);
    for (let i = cur.length; i >= 1; i--) await pob.call("remove_gem", { group_index: g, gem_index: i });
    for (const name of gems) {
      const r = await pob.call("add_gem", { group_index: g, gem_name: name, level: levels[name]?.[0] ?? 20, quality: levels[name]?.[1] ?? 20 });
      if (/error|not found|unknown/i.test(r)) return `ERR ${name}: ${r.slice(0, 120)}`;
    }
    await pob.call("set_main_skill", { group_index: g });
    return "ok";
  }
  async function stats() {
    const o = await pob.call("lua_get_stats", { category: "offense" });
    const a = await pob.call("lua_get_stats", { category: "all" });
    return { combined: num(o, "CombinedDPS"), total: num(o, "TotalDPS"), poison: num(a, "TotalPoisonDPS") || num(a, "PoisonDPS"), chainMax: num(a, "ChainMax"), proj: num(a, "ProjectileCount"), mult: num(a, "SkillDPSMultiplier") };
  }
  return { pob, setGroup, groupGems, stats };
}
