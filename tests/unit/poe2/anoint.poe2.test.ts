import { handleFindBestAnointment } from "../../../src/handlers/anointHandlers";

test("anointment uses distilled emotions in PoE2", async () => {
  const client = {
    evaluateAnointCandidates: async () => ({
      slot: "Amulet",
      baseType: "Jade Amulet",
      focus: "both",
      evaluated: 10,
      skipped: 0,
      base: { CombinedDPS: 1000, TotalEHP: 5000 },
      candidates: [
        {
          name: "Mental Perseverance",
          nodeId: 9226,
          dpsDelta: 0,
          ehpDelta: 100,
          score: 0.02,
          recipe: ["Ire", "Disgust", "Greed"],
        },
      ],
    }),
  };
  const result = await handleFindBestAnointment(
    { getLuaClient: () => client as never, ensureLuaClient: async () => {} },
    { slot: "Amulet", focus: "both", max_results: 1 },
  );
  const text = result.content[0].text;
  expect(text).toContain("Emotions: Ire (distilled) + Disgust (distilled) + Greed (distilled)");
  expect(text).not.toContain("Oils:");
});
