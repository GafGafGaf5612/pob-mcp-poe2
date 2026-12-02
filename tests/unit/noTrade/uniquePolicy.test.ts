import { loadPoe2Data, type Poe2Data } from "../../../src/services/noTrade/data";
import {
  DEFAULT_UNIQUE_EXCLUSIONS,
  parseUniqueBlocks,
  uniqueCandidatesForSlot,
  type UniqueExclusions,
} from "../../../src/services/noTrade/uniquePolicy";

let data: Poe2Data;

beforeAll(async () => {
  data = await loadPoe2Data();
});

test("variant blocks dedupe to a single Current candidate", () => {
  const anvil = parseUniqueBlocks(data).filter((unique) => unique.name === "The Anvil");
  expect(anvil).toHaveLength(1);
  expect(anvil[0].variant).toBe("Current");
  expect(anvil[0].baseName).toBe("Bloodstone Amulet");
});

test("candidates match the slot by base type", () => {
  const amulets = uniqueCandidatesForSlot(data, "Amulet", "droppable", DEFAULT_UNIQUE_EXCLUSIONS);
  expect(amulets.length).toBeGreaterThan(0);
  expect(amulets.every((unique) => data.bases[unique.baseName]?.type === "Amulet")).toBe(true);

  const rings = uniqueCandidatesForSlot(data, "Ring 1", "droppable", DEFAULT_UNIQUE_EXCLUSIONS);
  expect(rings.every((unique) => data.bases[unique.baseName]?.type === "Ring")).toBe(true);
});

test("policy none returns nothing; droppable honors the exclusion list; all keeps them", () => {
  expect(uniqueCandidatesForSlot(data, "Amulet", "none", DEFAULT_UNIQUE_EXCLUSIONS)).toEqual([]);

  const first = uniqueCandidatesForSlot(data, "Amulet", "droppable", DEFAULT_UNIQUE_EXCLUSIONS)[0];
  const exclusions: UniqueExclusions = { excluded: [first.name], note: "test", sources: {} };
  const droppable = uniqueCandidatesForSlot(data, "Amulet", "droppable", exclusions);
  expect(droppable.some((unique) => unique.name === first.name)).toBe(false);
  const all = uniqueCandidatesForSlot(data, "Amulet", "all", exclusions);
  expect(all.some((unique) => unique.name === first.name)).toBe(true);
});

test("excluded list is data-driven and names its source", () => {
  expect(Array.isArray(DEFAULT_UNIQUE_EXCLUSIONS.excluded)).toBe(true);
  expect(DEFAULT_UNIQUE_EXCLUSIONS.note).toMatch(/не проверено/);
});
