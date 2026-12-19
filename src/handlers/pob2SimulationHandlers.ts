import { wrapHandler } from "../utils/errorHandling.js";
import type { Pob2HandlerContext } from "./pob2ParityHandlers.js";
import { simulateReflect, simulateSurvive, simulateVolley, DAMAGE_TYPES } from "../services/poe2Simulation.js";

const pct = (value: number): string => `${(value * 100).toFixed(1)}%`;

export async function handlePob2Simulate(context: Pob2HandlerContext, args: Record<string, unknown>) {
  return wrapHandler("pob2 simulate", async () => {
    await context.ensureLuaClient();
    const lua = context.getLuaClient();
    if (!lua) throw new Error("Lua client not initialized");
    const model = String(args.model ?? "volley");

    if (model === "volley") {
      const result = await simulateVolley(lua, { monster_level: Number(args.monster_level ?? 80) });
      const lines = [
        `=== Volley simulation (monster level ${result.monsterLevel}, hit ${result.monsterHit}) ===`,
        "Model: 7 normal monsters / rare + 6 / Splitting 21, hit 0.8-1.2, 5% crit x1.5, suppression at its effect.",
        "",
      ];
      for (const kind of ["projectile", "spell"] as const) {
        const data = result[kind];
        lines.push(`${kind === "projectile" ? "Projectiles" : "Spells"}:`);
        for (const type of DAMAGE_TYPES) {
          const row = data.types[type];
          if (!row) continue;
          lines.push(
            `  ${type.padEnd(9)} hits to die ${row.hitsToDie.toFixed(1)}, evade ${row.notHitPct.toFixed(0)}%`
            + `${row.blockPct ? `, block ${row.blockPct.toFixed(0)}%` : ""}`
            + `${row.suppressionPct ? `, suppression ${row.suppressionPct.toFixed(0)}%` : ""}`
            + ` -> 7 shots ${pct(row.pack7)}, rare+6 ${pct(row.rare)}, split 21 ${pct(row.split21)}`,
          );
        }
        lines.push(
          `  weighted (normal mix): 7 shots ${pct(data.pack7)}, rare+6 ${pct(data.rare)}, split 21 ${pct(data.split21)}`,
          "",
        );
      }
      return { content: [{ type: "text" as const, text: lines.join("\n") }] };
    }

    if (model === "reflect") {
      const prevention = args.reflection_prevention as { physical?: number; elemental?: number } | undefined;
      const result = await simulateReflect(lua, {
        groups: Array.isArray(args.groups) ? (args.groups as number[]) : undefined,
        reflection_prevention: prevention,
      });
      const lines = [
        `=== Reflect simulation (monster level ${result.monsterLevel}) ===`,
        `Prevention (caller input): physical ${pct(result.prevention.physical)}, elemental ${pct(result.prevention.elemental)}.`,
        "Model: 18% of your damage reflected (T16 Punishing = physical, Mirrored = elemental).",
        "",
      ];
      if (result.groups.length === 0) lines.push("No skill group selected.");
      for (const group of result.groups) {
        const shares = Object.entries(group.shares).map(([type, value]) => `${type} ${pct(value)}`).join(", ");
        lines.push(`Group ${group.group}: hit ${Math.round(group.hit)}, DPS ${Math.round(group.dps)}, shares ${shares || "?"}`);
        for (const [label, row] of [["Mirrored (elemental)", group.mirrored], ["Punishing (physical)", group.punishing]] as const) {
          lines.push(
            `  ${label}: one reflected hit ${pct(row.oneShotFraction)} of your max hit; `
            + `${Math.round(row.perSecond)}/s vs recovery ${Math.round(row.recovery)}/s`
            + `${row.secondsToDie !== null ? ` -> dies in ~${row.secondsToDie.toFixed(1)} s` : " -> sustained"}`,
          );
        }
        lines.push("");
      }
      return { content: [{ type: "text" as const, text: lines.join("\n") }] };
    }

    if (model === "survive") {
      const result = await simulateSurvive(lua, {
        per_trauma: args.per_trauma === undefined ? undefined : Number(args.per_trauma),
        max_attacks: args.max_attacks === undefined ? undefined : Number(args.max_attacks),
      });
      if (!result.trauma) {
        return { content: [{ type: "text" as const, text: `Trauma timeline unavailable: ${result.reason ?? "not a Trauma build"}` }] };
      }
      const lines = [
        "=== Trauma self-damage timeline ===",
        `Model: before attack k you hold min(k-1, sustainable) stacks and take perTrauma*(N+1) physical, reduced by armour + base PDR; recovery = leech + regen + recoup over 4 s.`,
        `Life ${Math.round(result.life ?? 0)}, per-trauma ${Math.round(result.perTrauma ?? 0)}.`,
        "",
      ];
      for (const row of result.attacks ?? []) {
        lines.push(
          `attack ${String(row.attack).padStart(3)} t=${row.time.toFixed(2)}s stacks ${row.stacks} self-hit ${Math.round(row.selfHit)} life ${Math.round(row.life)}`,
        );
      }
      if (result.diedAtAttack !== undefined) {
        lines.push("", `DEAD at attack ${result.diedAtAttack} (t=${(result.diedAtTime ?? 0).toFixed(2)} s).`);
      } else {
        lines.push("", "Survived the simulated window.");
      }
      return { content: [{ type: "text" as const, text: lines.join("\n") }] };
    }

    return { content: [{ type: "text" as const, text: `Unknown model "${model}". Use volley, reflect or survive.` }] };
  });
}
