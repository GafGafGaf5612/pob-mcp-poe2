import { loadPoe2Data } from "../../../src/services/noTrade/data";

test("loads the real PoE2 dump and exposes known anchors", async () => {
  const data = await loadPoe2Data();
  expect(data.bases["Shortsword"].type).toBe("One Hand Sword");
  expect(data.mods["IncreasedLife3"].group).toBe("IncreasedLife");
  expect(
    data.essences["Metadata/Items/Currency/CurrencyLesserEssenceLife"].mods["Ring"],
  ).toBe("IncreasedLife2");
  expect(data.runes["Desert Rune"].weapon.lines[0]).toBe("Adds 7 to 11 Fire Damage");
});

test("rejects a data dir whose sha256 does not match the manifest", async () => {
  await expect(
    loadPoe2Data({ dataDir: "tests/fixtures/poe2/notrade-bad" }),
  ).rejects.toThrow(/manifest|sha256/i);
});
