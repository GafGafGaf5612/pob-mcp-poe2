import { loadPoe2Data, type Poe2Data } from "../../../src/services/noTrade/data";
import { craftItem, createRng, whiteItem } from "../../../src/services/noTrade/craftModel";
import type { RunResult } from "../../../src/services/noTrade/flows";
import type { SlotOutcome } from "../../../src/services/noTrade/gearOptimizer";
import { buildArtifact, renderReport } from "../../../src/services/noTrade/report";
import type { NoTradePolicy } from "../../../src/services/noTrade/policy";

let data: Poe2Data;

const policy: NoTradePolicy = {
  excludedBaseTags: [],
  leagueEssenceTypes: ["Abyss", "Breach", "Delirium", "Horror", "Hysteria", "Insanity"],
  hiddenBasesExcluded: true,
  runesAvailable: true,
};

function result(): RunResult {
  const rare = craftItem({
    data,
    policy,
    slot: "Body Armour",
    baseName: "Steel Plate",
    ilvl: 80,
    effort: "league-start",
    rng: createRng(1),
  });
  const white = whiteItem("Helmet", "Avian Mask", data.bases["Avian Mask"], 80);
  const slots: SlotOutcome[] = [
    { slot: "Helmet", item: white, before: 100, after: 100, ehpBefore: 1000, ehpAfter: 1000, rejected: [], considered: 3 },
    { slot: "Body Armour", item: rare, before: 100, after: 140, ehpBefore: 1000, ehpAfter: 1300, rejected: ["x: illegal"], considered: 5 },
  ];
  return {
    mode: "regear",
    savedPath: "builds/2026-12-02_notrade-mode/x.xml",
    slots,
    stats: { original: { dps: 100, ehp: 1000 }, after: { dps: 140, ehp: 1300 } },
    finalStats: {
      TotalDPS: 140,
      TotalEHP: 1300,
      Life: 2000,
      FireResist: 75,
      ColdResist: 70,
      LightningResist: 75,
      ChaosResist: 10,
      Str: 200,
      Dex: 100,
      Int: 100,
    },
    notes: ["Flasks are outside v1"],
  };
}

const opts = { seed: 7, effort: "league-start" as const, uniquePolicy: "droppable" as const };

beforeAll(async () => {
  data = await loadPoe2Data();
});

test("report prints model parameters, slots and resist gaps", () => {
  const text = renderReport(result(), { ...opts, detail: false });
  expect(text).toContain("Seed: 7");
  expect(text).toContain("Effort: league-start");
  expect(text).toContain("Unique policy: droppable");
  expect(text).toContain("Body Armour");
  expect(text).toContain("Cold resistance: 70 (gap 5)");
  expect(text).toContain("не проверено");
  expect(text).not.toContain("модель, не шансы игры");
});

test("detail mode says the probabilities are a model, not game odds", () => {
  const text = renderReport(result(), { ...opts, detail: true });
  expect(text).toContain("модель, не шансы игры");
});

test("artifact is reproducible and carries no trade or price fields", () => {
  const artifact = buildArtifact(result(), { ...opts, detail: false });
  expect(artifact.slots).toHaveLength(2);
  expect((artifact.slots as any[])[1].mods.length).toBeGreaterThan(0);
  const json = JSON.stringify(artifact);
  expect(json).not.toMatch(/"trade"|"price"/i);
  expect((artifact.assumptions as string[]).join(" ")).toContain("не проверено");
});

test("report says the build is not assembled when an elemental cap is missed", () => {
  const res = result();
  res.finalStats.ColdResist = 70;
  const text = renderReport(res, { ...opts, detail: false });
  expect(text).toContain("не собран");
  expect(text).toContain("Cold");
});

test("detail mode prints per-slot candidate counts", () => {
  const text = renderReport(result(), { ...opts, detail: true });
  expect(text).toContain("considered: 5");
});

test("a unique slot prints its name and variant", () => {
  const res = result();
  res.slots = [
    {
      slot: "Amulet",
      item: null,
      unique: { name: "The Anvil", baseName: "Bloodstone Amulet", variant: "Current", text: "x" },
      before: 1,
      after: 2,
      ehpBefore: 1,
      ehpAfter: 2,
      rejected: [],
      considered: 1,
    },
  ];
  const text = renderReport(res, { ...opts, detail: false });
  expect(text).toContain("Unique The Anvil");
  expect(text).toContain("Bloodstone Amulet");
});
