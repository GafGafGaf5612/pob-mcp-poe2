// Trauma self-damage timeline (formula: PoB CalcOffence.lua:6097-6108 and poewiki):
// before attack k you hold N=k-1 stacks and take perTrauma*(N+1) physical as a hit, reduced by armour + base PDR.
// Recovery between attacks: leech (at its cap while hitting) + regen; 8% recoup returned over 4 s.
//   node survive.mjs <folder/build.xml> [perTrauma=169]
import { connect } from "../lib/pobmcp.mjs";
import { bn } from "../lib/paths.mjs";
const pob = await connect();
await pob.call("lua_load_build", { build_name: bn(process.argv[2]) });
const PER = Number(process.argv[3] ?? 169);
// export_full_stats lists only a subset unless filtered, so ask for each key by name
const g = async (k) => { const t = await pob.call("export_full_stats", { filter: k }); const m = t.match(new RegExp(`"${k}": ([-0-9.e+]+)`)); return m ? Number(m[1]) : NaN; };
const S = {};
for (const [n, k] of [["life", "Life"], ["armour", "Armour"], ["basePDR", "BasePhysicalDamageReduction"], ["pdrMax", "DamageReductionMax"], ["speed", "Speed"], ["leech", "LifeLeechGainRate"], ["regen", "LifeRegenRecovery"], ["recoup", "LifeRecoup"], ["sustain", "SustainableTrauma"], ["selfHit", "SelfHitDamage"], ["combined", "CombinedDPS"]]) S[n] = await g(k);
console.log(JSON.stringify(S));
// SustainableTrauma is a boolean and is omitted from numeric exports when false.
// Do not turn that into NaN stacks / NaN life and silently report a live build.
if (!Number.isFinite(S.sustain)) {
  console.log("NO TRAUMA: SustainableTrauma is absent (not a Trauma/Boneshatter build)");
  pob.close();
  process.exit(0);
}
const taken = (raw) => { const armourRed = Math.round(S.armour / (S.armour + 5 * raw) * 100); return raw * (1 - Math.min(S.pdrMax || 90, armourRed + (S.basePDR || 0)) / 100); };
let life = S.life, t = 0, recoupQ = [];
const dt = 1 / S.speed;
for (let k = 1; k <= 200; k++) {
  const N = Math.min(k - 1, S.sustain);
  const d = taken(PER * (N + 1));
  life -= d;
  if (life <= 0) { console.log(`DEAD at attack ${k} (t=${t.toFixed(2)} s, ${N} stacks, last self-hit ${Math.round(d)})`); break; }
  recoupQ.push({ amt: d * (S.recoup || 0) / 100, until: t + 4 });
  t += dt;
  const rec = (S.leech + S.regen) * dt + recoupQ.filter((r) => r.until > t).reduce((a, r) => a + r.amt / 4 * dt, 0);
  life = Math.min(S.life, life + rec);
  if (k <= 12 || k % 10 === 0) console.log(`attack ${String(k).padStart(3)} t=${t.toFixed(2)}s stacks ${N} self-hit ${Math.round(d)} life ${Math.round(life)}`);
}
pob.close(); process.exit(0);
