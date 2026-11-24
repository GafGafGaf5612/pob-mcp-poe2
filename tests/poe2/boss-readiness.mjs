// PoE2 boss readiness: derived HP from client tables + build time to kill.
import assert from "node:assert/strict";

process.env.POB_GAME = "poe2";

const { handleCheckBossReadiness } = await import("../../build/handlers/bossReadinessHandlers.js");
const { findPoe2Boss, listPoe2Bosses } = await import("../../build/services/poe2BossData.js");

const jamanra = await findPoe2Boss("Jamanra, the Abomination");
assert.equal(jamanra.areaId, "MapUberBoss_CopperCitadel");
assert.equal(jamanra.areaLevel, 80);
assert.equal(jamanra.lifeMultiplier, 608);
assert.equal(jamanra.hp, 188875);
assert.equal(await findPoe2Boss("no such boss"), null);
assert.equal((await listPoe2Bosses(3)).length, 3);

const context = {
  ensureLuaClient: async () => {},
  getLuaClient: () => ({
    getStats: async () => ({ CombinedDPS: 100000, TotalDPS: 100000, MinionTotalDPS: 0, TotalEHP: 5000, Life: 3000 }),
  }),
};
const response = await handleCheckBossReadiness(context, "Jamanra, the Abomination");
const text = response.content[0].text;
assert.match(text, /Boss Readiness: Jamanra, the Abomination/);
assert.match(text, /188,875/);
assert.match(text, /1\.89 s/);
assert.match(text, /Not modelled: boss skill damage/);

const zarokh = await findPoe2Boss("Zarokh, the Temporal");
assert.equal(zarokh.areaLevel, 22);
const zResponse = await handleCheckBossReadiness(context, "Zarokh, the Temporal");
assert.match(zResponse.content[0].text, /campaign version of this encounter/);
console.log("PASS boss: Jamanra HP and TTK; Zarokh campaign warning");
