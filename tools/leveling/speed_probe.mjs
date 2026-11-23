// Bandit choice and speed nodes for leveling: Kill all (+1 point) vs Alira (+15% res) vs Kraityn (+8% MS) vs Oak (+40 life);
// a non-kill-all choice costs the weakest removable leaf of the tree. Also Deadeye lab-1 Focal Point vs Gathering Winds,
// and Fleetfoot taken early. Speed = EffectiveMovementSpeedMod (includes action speed from Tailwind).
import fs from "node:fs";
import { connect } from "../lib/pobmcp.mjs";
import { treeOf } from "./stage.mjs";
import { bn, data } from "../lib/paths.mjs";
const T = JSON.parse(fs.readFileSync(data("tree330.json"), "utf8"));
const pob = await connect();
const g = (t, k) => Number((t.match(new RegExp(`"${k}": (-?[\\d.e+]+)`)) || [])[1] ?? NaN);
async function st() {
  const t = (await pob.call("export_full_stats", { filter: "DPS" })) + (await pob.call("export_full_stats", { filter: "EHP" })) + (await pob.call("export_full_stats", { filter: "Resist" })) + (await pob.call("export_full_stats", { filter: "Speed" })) + (await pob.call("export_full_stats", { filter: "Life" }));
  return { dps: g(t, "CombinedDPS"), ehp: g(t, "TotalEHP"), res: [g(t, "FireResist"), g(t, "ColdResist"), g(t, "LightningResist")], ms: g(t, "EffectiveMovementSpeedMod"), life: g(t, "LifeUnreserved") || g(t, "Life") };
}
const fmt = (s) => `DPS ${Math.round(s.dps)} EHP ${Math.round(s.ehp)} life ${Math.round(s.life)} res ${s.res.join("/")} speed x${s.ms.toFixed(3)}`;
const out = {};
for (const f of process.argv.slice(2)) {
  await pob.call("lua_load_build", { build_name: bn(f) });
  const tr = treeOf(f);
  const alloc = new Set(tr.nodes.filter((n) => T[n] && !T[n].asc && T[n].start == null));
  const leaves = [...alloc].filter((n) => !T[n].mastery && T[n].adj.filter((a) => alloc.has(a)).length === 1);
  out[f] = {};
  for (const b of ["None", "Alira", "Kraityn", "Oak"]) {
    await pob.call("set_config", { config_name: "bandit", value: b });
    let s = await st(), drop = null;
    if (b !== "None") {
      let best = null;
      for (const n of leaves) {
        const r = await pob.call("lua_simulate", { removeNodes: [Number(n)] });
        const dps = Number((r.match(/Combined DPS: [\d,.]+ → ([\d,.]+)/) || [, String(s.dps)])[1].replace(/,/g, ""));
        const ehp = Number((r.match(/Effective HP: [\d,.]+ → ([\d,.]+)/) || [, String(s.ehp)])[1].replace(/,/g, ""));
        const loss = Math.log(s.dps / dps) + 0.5 * Math.log(s.ehp / ehp);
        if (!best || loss < best.loss) best = { n, loss, dps, ehp };
      }
      drop = T[best.n].name; s = { ...s, dps: best.dps, ehp: best.ehp };
    }
    out[f][b] = { ...s, drop };
    console.log(`${f.padEnd(17)} ${b.padEnd(8)} ${fmt(s)}${drop ? "  (минус узел " + drop + ")" : ""}`);
  }
  await pob.call("set_config", { config_name: "bandit", value: "None" });
}
fs.writeFileSync("speed_probe.json", JSON.stringify(out, null, 1));
pob.close(); process.exit(0);
