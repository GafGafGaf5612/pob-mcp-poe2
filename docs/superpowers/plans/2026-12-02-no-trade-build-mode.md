# No-trade build mode (PoE2) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Add an MCP tool `create_no_trade_build` that produces a PoE2 build whose gear is obtainable without trade: white bases plus emulated crafting (essences, weighted mods, runes), optionally starting from scratch (class + skill + grown tree + gems).

**Architecture:** A pure-TS `noTrade` service layer (data, policy, craft model, item text, unique policy) feeds a gear optimizer and a tree grower that talk to PoB2 only through the existing `PoBLuaApiClient`. A thin handler orchestrates `regear` / `assemble`, saves the XML under `builds/`, and renders a report. Trade clients are never constructed or called.

**Tech Stack:** TypeScript (CommonJS build via `tsc`), Jest (ts-jest), Node `fs`/`crypto`, existing Lua bridge (`src/pobLuaBridge.ts`), PoB2 data dumps in `tools/data/*.poe2.json`, `src/data/tree05.generated.ts` (`TREE05`), `src/data/gems05.generated.ts` (`GEMS05`).

**Spec:** `docs/superpowers/specs/2026-12-02-no-trade-build-mode-design.md`

## Global Constraints

- PoE2 only. `POB_GAME=poe2` is the active mode; do not change trade-mode behaviour.
- Never call `TradeApiClient` or require `POE_SESSION_ID` in this mode. The tool must work with `POE_TRADE_ENABLED=false`.
- All writes go under `POB_DIRECTORY` via `resolveBuildFile`/`saveBuild`; create the task folder before saving (`atomicWriteFile` does not `mkdir`).
- Gear slots v1: `Helmet`, `Body Armour`, `Gloves`, `Boots`, `Belt`, `Amulet`, `Ring 1`, `Ring 2`, `Weapon 1`, `Weapon 2`.
- Defaults: `effort="league-start"`, `unique_policy="droppable"`, `detail=false`, `level=90`.
- Item legality: ≤3 prefixes, ≤3 suffixes, no duplicate affix `group`, every mod `level <= ilvl`, runes ≤ `socketLimit`, item `ilvl = character level`.
- No invented data: when weight/drop/odds data is absent, print “не проверено”; never substitute a guess.
- `<Notes>` in generated XML must be ASCII/English (PoB fonts lack Cyrillic).
- Deterministic: same inputs + `seed` → identical item list. Default seed = FNV-1a hash of the goal string.
- Build before test: `npm run build` then `npm test`; PoE2 data checks: `npm run test:poe2`.

## Review Focus

- Empty/typo `build_name` or `class_name`: tool returns a clear error, never a half-saved build.
- A slot with no legal self-crafted candidate (e.g. weapon base missing): slot falls back to a white base, never keeps the traded item.
- `ilvl` below every useful mod tier: craft must still produce a legal item (white + essence if any), not crash.
- Rune socket count mismatch (rune list longer than `socketLimit`): truncate and report, never emit more `Rune:` lines than sockets.
- Resistance cap unreachable at league start: report “недокап X”, keep the item legal, never silently accept the shortfall.

---

### Task 1: Data loader with manifest verification

**Files:**
- Create: `src/services/noTrade/data.ts`
- Test: `tests/unit/noTrade/data.test.ts`

**Interfaces:**
- Produces:
  - `interface BaseRecord { type: string; quality?: number; socketLimit?: number; tags: string[]; implicit?: string; implicitModTypes?: string[][]; weapon?: Record<string, number>; armour?: Record<string, number>; req?: { level?: number; str?: number; dex?: number; int?: number }; subType?: string; hidden?: boolean }`
  - `interface ModRecord { lines: string[]; type: string; affix: string; level: number; group: string; statOrder: number[]; weightKey: string[]; weightVal: number[]; modTags: string[] }`
  - `interface EssenceRecord { name: string; type: string; tierLevel: number; lines: string[]; mods: Record<string, string> }`
  - `interface RuneRecord { type: string; isSocketBound: boolean; rank: number[]; lines: string[]; statOrder: number[] }`
  - `interface Poe2Data { bases: Record<string, BaseRecord>; mods: Record<string, ModRecord>; essences: Record<string, EssenceRecord>; runes: Record<string, Record<string, RuneRecord>>; uniques: Record<string, string[]> }`
  - `loadPoe2Data(options?: { dataDir?: string; manifest?: string }): Promise<Poe2Data>`

- [ ] **Step 1: Write the failing test** — `tests/unit/noTrade/data.test.ts`

```ts
import { loadPoe2Data } from "../../../src/services/noTrade/data";

test("loads the real PoE2 dump and exposes known anchors", async () => {
  const data = await loadPoe2Data();
  expect(data.bases["Shortsword"].type).toBe("One Hand Sword");
  expect(data.mods["IncreasedLife3"].group).toBe("IncreasedLife");
  expect(data.essences["Metadata/Items/Currency/CurrencyLesserEssenceLife"].mods["Ring"]).toBe("IncreasedLife2");
  expect(data.runes["Desert Rune"].weapon.lines[0]).toBe("Adds 7 to 11 Fire Damage");
});

test("rejects a data dir whose sha256 does not match the manifest", async () => {
  await expect(loadPoe2Data({ dataDir: "tests/fixtures/poe2/notrade-bad" })).rejects.toThrow(/manifest|sha256/i);
});
```

- [ ] **Step 2: Run to verify it fails** — `npx jest tests/unit/noTrade/data.test.ts` → FAIL (module not found).

- [ ] **Step 3: Implement `src/services/noTrade/data.ts`**

Resolve default paths with `fileURLToPath(new URL("../../../tools/data/bases_poe2.json", import.meta.url))` (three levels up from `src/services/noTrade`), same for `mods_poe2.json`, `uniques_poe2.json`, and `poe2-data.manifest.json`. Read the manifest, verify each output file’s `sha256` with `crypto.createHash("sha256")`, then `JSON.parse`. Throw `Poe2DataError` (exported) with the mismatching file name on failure. Add a mtime+size cache like `src/services/poe2Rates.ts` so repeated calls do not re-read 1.2 MB.

- [ ] **Step 4: Add fixture** `tests/fixtures/poe2/notrade-bad/{bases_poe2.json,mods_poe2.json,uniques_poe2.json,poe2-data.manifest.json}` — copy the manifest but make one `bases_poe2.json` hash wrong (small files may be `{}`).

- [ ] **Step 5: Run tests** — `npx jest tests/unit/noTrade/data.test.ts` → PASS.

- [ ] **Step 6: Commit** — `git add src/services/noTrade/data.ts tests/unit/noTrade/data.test.ts tests/fixtures/poe2/notrade-bad && git commit -m "feat(noTrade): load and verify PoE2 data dumps"`

---

### Task 2: Availability policy and slot mapping

**Files:**
- Create: `src/services/noTrade/policy.ts`, `src/data/noTradePolicy.json`
- Test: `tests/unit/noTrade/policy.test.ts`

**Interfaces:**
- Consumes: `Poe2Data`, `CraftEffort`.
- Produces:
  - `type CraftEffort = "league-start" | "mid" | "endgame"`
  - `interface NoTradePolicy { excludedBaseTags: string[]; leagueEssenceTypes: string[]; hiddenBasesExcluded: boolean; runesAvailable: boolean }`
  - `const SLOT_TO_WEIGHT_KEY: Record<string, string>` (`Helmet→helmet`, `Body Armour→body_armour`, `Gloves→gloves`, `Boots→boots`, `Belt→belt`, `Amulet→amulet`, `Ring 1|Ring 2→ring`, `Weapon 1|Weapon 2→default`)
  - `modWeightFor(mod: ModRecord, weightKey: string): number` — index lookup, fall back to `default`, else 0.
  - `isBaseAvailable(name: string, base: BaseRecord, policy: NoTradePolicy): boolean`
  - `essencesForSlot(data: Poe2Data, slot: string, ilvl: number, effort: CraftEffort, policy: NoTradePolicy): Array<{ id: string; record: EssenceRecord; modId: string }>`
  - `runesForSlot(data: Poe2Data, base: BaseRecord, policy: NoTradePolicy): Array<{ name: string; record: RuneRecord }>`

- [ ] **Step 1: Write failing tests**

```ts
test("hidden bases are excluded", () => {
  expect(isBaseAvailable("Runemastered X", { type: "Body Armour", tags: [], hidden: true }, policy)).toBe(false);
});

test("league essences are league-start-excluded and endgame-included", () => {
  expect(essencesForSlot(data, "Ring 1", 90, "league-start", policy).some(e => e.record.type === "Breach")).toBe(false);
  expect(essencesForSlot(data, "Ring 1", 90, "endgame", policy).some(e => e.record.type === "Breach")).toBe(true);
});

test("essence tierLevel above ilvl is not offered", () => {
  expect(essencesForSlot(data, "Ring 1", 10, "league-start", policy).every(e => e.record.tierLevel <= 10)).toBe(true);
});

test("weight lookup falls back to default and returns 0 for disallowed slots", () => {
  const mod = data.mods["IncreasedLife3"];
  expect(modWeightFor(mod, "ring")).toBe(1);
  expect(modWeightFor({ ...mod, weightKey: ["ring"], weightVal: [0] }, "belt")).toBe(0);
});
```

- [ ] **Step 2: Run to verify failure** — `npx jest tests/unit/noTrade/policy.test.ts` → FAIL.

- [ ] **Step 3: Implement policy + JSON**

`src/data/noTradePolicy.json` holds lists with `source` fields (metadata only): `excludedBaseTags: ["hidden"]`, `leagueEssenceTypes: ["Abyss","Breach","Delirium","Horror","Hysteria","Insanity"]`, `hiddenBasesExcluded: true`, `runesAvailable: true`, plus `sources` strings. Implement lookups; no hand-written base/mod names in code.

- [ ] **Step 4: Run tests** → PASS. Add a test that every `SLOT_TO_WEIGHT_KEY` value appears in at least one real `weightKey` array (guards typos).

- [ ] **Step 5: Commit** — `git commit -m "feat(noTrade): availability policy and slot weight mapping"`

---

### Task 3: Craft model, item text, legality

**Files:**
- Create: `src/services/noTrade/craftModel.ts`, `src/services/noTrade/itemText.ts`, `src/services/noTrade/legality.ts`
- Test: `tests/unit/noTrade/craftModel.test.ts`, `tests/unit/noTrade/itemText.test.ts`

**Interfaces:**
- Consumes: `Poe2Data`, `NoTradePolicy`, Task 2 helpers.
- Produces:
  - `createRng(seed: number): () => number` — mulberry32.
  - `medianRoll(line: string): string` — replaces `(a-b)` with the rounded-down midpoint; leaves single numbers untouched.
  - `interface CraftedItem { slot: string; baseName: string; baseType: string; ilvl: number; rarity: "Rare"; prefixes: ModRecord[]; suffixes: ModRecord[]; essence?: EssenceRecord; runes: string[]; text: string }`
  - `craftItem(args: { data; policy; slot; baseName; ilvl; effort; rng; essenceId?: string }): CraftedItem`
  - `craftVariants(args, count: number): CraftedItem[]` — same base/essence, different random draws.
  - `buildItemText(item: CraftedItem): string`
  - `checkLegality(item: CraftedItem, data: Poe2Data): string[]` — empty array means legal.
  - `whiteItem(slot: string, baseName: string, base: BaseRecord): CraftedItem` — fallback.

- [ ] **Step 1: Write failing tests**

```ts
test("same seed produces the same item", () => {
  const a = craftItem({ ...args, rng: createRng(42) });
  const b = craftItem({ ...args, rng: createRng(42) });
  expect(a).toEqual(b);
});

test("never exceeds 3 prefixes or 3 suffixes and never repeats a group", () => {
  for (let seed = 1; seed <= 50; seed++) {
    const item = craftItem({ ...args, rng: createRng(seed) });
    expect(checkLegality(item, data)).toEqual([]);
    expect(new Set([...item.prefixes, ...item.suffixes].map(m => m.group)).size)
      .toBe(item.prefixes.length + item.suffixes.length);
    expect(item.prefixes.length).toBeLessThanOrEqual(3);
    expect(item.suffixes.length).toBeLessThanOrEqual(3);
  }
});

test("median roll picks the middle of a range", () => {
  expect(medianRoll("+(30-39) to maximum Life")).toBe("+34 to maximum Life");
  expect(medianRoll("Adds 7 to 11 Fire Damage")).toBe("Adds 7 to 11 Fire Damage");
});

test("rune count never exceeds socketLimit", () => {
  const item = craftItem({ ...args, baseName: "Shortsword", rng: createRng(7) }); // socketLimit 3
  expect(item.runes.length).toBeLessThanOrEqual(data.bases["Shortsword"].socketLimit!);
});
```

`tests/unit/noTrade/itemText.test.ts`:

```ts
import { parseItem } from "../../../src/services/itemParser";

test("generated rare text parses with no unparsed lines", () => {
  const item = craftItem({ ...args, rng: createRng(1) });
  const parsed = parseItem(item.text);
  expect(parsed.unparsed).toEqual([]);
  expect(parsed.rarity).toBe("Rare");
  expect(parsed.base).toBe(item.baseName);
});
```

- [ ] **Step 2: Run to verify failure** → FAIL.

- [ ] **Step 3: Implement**

`craftItem`: pick the essence’s guaranteed mod for the slot (or none), place it in the prefix/suffix slot by `mod.type`, then draw mods weighted by `modWeightFor` among `level <= ilvl`, skipping used groups and full affix sides. `effort` controls random count: league-start 1–2 total random mods, mid 2–3, endgame 3–4 (still capped at 3+3). Runes: pick the first `socketLimit` runes returned by `runesForSlot` (ranking refined in Task 5 by measurement).

`buildItemText` mirrors `tests/fixtures/poe2/item-oracle-samples.json`: `Item Class`, `Rarity`, name, base, `Item Level: N`, `Sockets: S …`, `Rune: …`, `Implicits: 0`, then mod lines. Use a generated rare name (`Rare ${base}` is not accepted by PoB naming? use `"Crafted " + base`).

`checkLegality`: affix counts, group uniqueness, `level <= ilvl`, rune count, base existence.

- [ ] **Step 4: Run tests** → PASS, including offline `parseItem` round-trip.

- [ ] **Step 5: Commit** — `git commit -m "feat(noTrade): seeded craft model, item text and legality"`

---

### Task 4: Unique candidates and variant dedupe

**Files:**
- Create: `src/services/noTrade/uniquePolicy.ts`, `src/data/noTradeUniqueExclusions.json`
- Test: `tests/unit/noTrade/uniquePolicy.test.ts`

**Interfaces:**
- Produces:
  - `type UniquePolicy = "none" | "droppable" | "all"`
  - `interface UniqueCandidate { name: string; baseName: string; text: string; variant: string }`
  - `parseUniqueBlocks(data: Poe2Data): UniqueCandidate[]` — first line = name, second = base, groups `Variant: X` sections, prefers `Current`.
  - `uniqueCandidatesForSlot(data, slot, policy, exclusions): UniqueCandidate[]`

- [ ] **Step 1: Write failing tests**

```ts
test("variant blocks dedupe to Current", () => {
  const anvil = parseUniqueBlocks(data).filter(u => u.name === "The Anvil");
  expect(anvil).toHaveLength(1);
  expect(anvil[0].variant).toBe("Current");
});

test("policy none returns nothing; droppable drops excluded names; all keeps them", () => {
  expect(uniqueCandidatesForSlot(data, "Amulet", "none", exclusions)).toEqual([]);
  const droppable = uniqueCandidatesForSlot(data, "Amulet", "droppable", exclusions);
  expect(droppable.some(u => exclusions.excluded.includes(u.name))).toBe(false);
  expect(uniqueCandidatesForSlot(data, "Amulet", "all", exclusions).length).toBeGreaterThanOrEqual(droppable.length);
});
```

- [ ] **Step 2: Run to verify failure** → FAIL.

- [ ] **Step 3: Implement** — parse blocks by `\n\n` separators; base = second non-`Variant:` line; determine slot by matching base name against `data.bases[baseName].type` via a `BASE_TYPE_TO_SLOT` map (`Body Armour`, `Helmet`, `Gloves`, `Boots`, `Belt`, `Amulet`, `Ring`, one-/two-hand weapon types, `Shield`, `Quiver`). Exclusions JSON: `{ "excluded": [], "sources": { ... } }` with a comment field `note: "источник не проверен"`. Do not invent names — empty list is acceptable for v1 and must be reported as such.

- [ ] **Step 4: Run tests** → PASS.

- [ ] **Step 5: Commit** — `git commit -m "feat(noTrade): unique candidates with variant dedupe"`

---

### Task 5: Gear optimizer (measured, slot by slot)

**Files:**
- Create: `src/services/noTrade/gearOptimizer.ts`
- Test: `tests/unit/noTrade/gearOptimizer.test.ts`

**Interfaces:**
- Consumes: Tasks 1–4; a narrow Lua interface:
  ```ts
  export interface GearLua {
    addItem(text: string, slot: string): Promise<{ id: number }>;
    getStats(fields?: string[]): Promise<Record<string, number | string>>;
  }
  ```
- Produces:
  - `const GEAR_SLOTS = ["Helmet","Body Armour","Gloves","Boots","Belt","Amulet","Ring 1","Ring 2","Weapon 1","Weapon 2"] as const`
  - `interface SlotOutcome { slot: string; item: CraftedItem | null; before: number; after: number; ehpBefore: number; ehpAfter: number; rejected: string[] }`
  - `metric(dps: number, ehp: number): number` — `Math.log(dps) + 0.5 * Math.log(ehp)`; 0-safe.
  - `optimizeGear(args: { lua: GearLua; data; policy; slotBases: Record<string, string>; ilvl; effort; seed; uniqueCandidates?: Record<string, UniqueCandidate[]>; log?: (line: string) => void }): Promise<SlotOutcome[]>`

- [ ] **Step 1: Write failing tests with a fake Lua**

```ts
test("equips the best measured variant for each slot and falls back to white", async () => {
  const lua = fakeLua({ "Helmet": [10, 30, 20], "Body Armour": [5] }); // dps per added item
  const out = await optimizeGear({ ...args, lua, slotBases: { "Helmet": "Iron Helm", "Body Armour": "Steel Plate" } });
  expect(out.find(o => o.slot === "Helmet")!.item!.rarity).toBe("Rare"); // best of variants, not first
  expect(lua.equipped.Helmet).toBe(2); // index of best item
});

test("a slot with no legal candidate yields a white base, never the old item", async () => {
  const out = await optimizeGear({ ...args, slotBases: { "Ring 1": "Iron Ring" }, lua: fakeLua({}) });
  expect(out[0].item!.rarity).toBe("Rare"); // whiteItem still returns CraftedItem
  expect(out[0].item!.prefixes).toEqual([]);
});
```

- [ ] **Step 2: Run to verify failure** → FAIL.

- [ ] **Step 3: Implement**

Two passes: pass 1 slots ordered `Belt, Amulet, Ring 1, Ring 2, Helmet, Body Armour, Gloves, Boots`, pass 2 `Weapon 1, Weapon 2`. For each slot: build 3–6 candidates (essence variants × rolls + unique candidates on `unique_policy`), `addItem` each, `getStats(["TotalDPS","CombinedDPS","TotalEHP","Life","EnergyShield","FireResist","ColdResist","LightningResist","ChaosResist"])`, compute metric, re-equip the best, and record `rejected` reasons (degrades metric, illegal, unmet requirements). If all fail, equip `whiteItem`. Attribute check: compare `parseItem(...).requirements` with live `Str/Dex/Int` from `getStats`; if unmet, reject.

- [ ] **Step 4: Run tests** → PASS. Add a determinism test: two runs, same seed → same `item.text` per slot.

- [ ] **Step 5: Commit** — `git commit -m "feat(noTrade): measured gear optimizer with white fallback"`

---

### Task 6: PoE2 tree grower

**Files:**
- Create: `src/services/noTrade/treeGrower.ts`
- Test: `tests/unit/noTrade/treeGrower.test.ts`

**Interfaces:**
- Consumes: `TREE05` from `src/data/tree05.generated.ts`; narrow Lua:
  ```ts
  export interface TreeLua {
    getTree(): Promise<{ pointsBudget?: number; commonPointsUsed?: number; ascendancyPointsUsed?: number; ascendancyPointsMax?: number; nodes?: Array<number|string> }>;
    calcWith(params: { addNodes?: Array<number|string> }): Promise<{ output: Record<string, number|string>; base: Record<string, number|string> }>;
  }
  ```
- Produces:
  - `interface GrowArgs { lua: TreeLua; classId: number; ascendClassId?: number; skillTags: string[]; maxMeasuredPerStep?: number; maxSteps?: number; minGain?: number }`
  - `interface GrowResult { nodes: Array<number|string>; steps: Array<{ node: number|string; path: Array<number|string>; gain: number }>; stoppedBecause: "budget" | "no-candidate" | "min-gain" | "max-steps" }`
  - `growTree(args: GrowArgs): Promise<GrowResult>`

- [ ] **Step 1: Write failing tests against a tiny fake tree and fake `calcWith`** — assert: path nodes are connected through `connections`, starting from the class start node, no node allocated twice, stops at the budget, and measurement calls are bounded by `maxMeasuredPerStep * steps`.

- [ ] **Step 2: Run to verify failure** → FAIL.

- [ ] **Step 3: Implement** — BFS over `TREE05` `connections` from allocated set; candidate filter: node `stats` match `/life|resistance|damage|attack|spell|minion|energy shield|armour|evasion|critical/i` or `skillTags` intersect; measure with `calcWith({ addNodes: path })`; score `log(dps) + 0.5*log(ehp)` gain per point; commit best path; after common points, repeat for ascendancy nodes (`ascendancyName === ascendClassId`) up to `ascendancyPointsMax`.

- [ ] **Step 4: Run tests** → PASS.

- [ ] **Step 5: Commit** — `git commit -m "feat(noTrade): greedy measured PoE2 tree grower"`

---

### Task 7: Regear and assemble flows

**Files:**
- Create: `src/services/noTrade/flows.ts`
- Test: `tests/unit/noTrade/flows.test.ts`

**Interfaces:**
- Consumes: Tasks 5–6; `PoBLuaApiClient` methods `loadBuildXml`, `newBuild`, `setLevel`, `createSocketGroup`, `addGem`, `getStats`, `getTree`, `saveBuild`, `getItems`.
- Produces:
  - `interface RunArgs { mode: "regear"|"assemble"; buildName?: string; className?: string; ascendancy?: string; primarySkill?: string; weaponBase?: string; level: number; effort: CraftEffort; uniquePolicy: UniquePolicy; detail: boolean; seed: number; saveName: string; buildDir: string; data; policy; lua; readBuildXml?: (name: string) => Promise<string> }`
  - `interface RunResult { mode; savedPath; slots: SlotOutcome[]; grow?: GrowResult; stats: { original; after }; notes: string[] }`
  - `runNoTrade(args: RunArgs): Promise<RunResult>`

- [ ] **Step 1: Write failing tests**

```ts
test("regear equips all ten slots and never loads an old item back", async () => {
  const lua = fakeFullLua({ items: tenTradedItems });
  const res = await runNoTrade({ ...args, mode: "regear", lua });
  expect(res.slots).toHaveLength(10);
  expect(lua.equippedNames.every(n => !n.startsWith("Traded"))).toBe(true);
});

test("assemble creates a build, a skill group and grows the tree before gearing", async () => {
  const lua = fakeFullLua({});
  const res = await runNoTrade({ ...args, mode: "assemble", className: "Ranger", primarySkill: "Lightning Arrow", weaponBase: "Bow", lua });
  expect(lua.calls.slice(0, 3)).toEqual(["newBuild", "setLevel", "createSocketGroup"]);
  expect(res.grow!.nodes.length).toBeGreaterThan(0);
});
```

- [ ] **Step 2: Run to verify failure** → FAIL.

- [ ] **Step 3: Implement** — `regear`: `loadBuildXml(await readBuildXml(buildName))`, capture `getStats`, derive `slotBases` from `getItems()` (`baseName`→base type), run `optimizeGear`, `saveBuild(buildDir/saveName, true)`. `assemble`: `newBuild({className, ascendancy})`, `setLevel(level)`, `createSocketGroup({label: "Main"})`, `addGem({groupIndex, gemName: primarySkill, level: 20})`, supports via `SkillGemService.getCompatibleSupportNames(primarySkill)` (max 4), `growTree`, then `optimizeGear` with bases from `weaponBase`/slot defaults.

- [ ] **Step 4: Run tests** → PASS.

- [ ] **Step 5: Commit** — `git commit -m "feat(noTrade): regear and assemble flows"`

---

### Task 8: Report and JSON artifact

**Files:**
- Create: `src/services/noTrade/report.ts`
- Test: `tests/unit/noTrade/report.test.ts`

**Interfaces:**
- Produces:
  - `renderReport(res: RunResult, opts: { seed: number; effort: CraftEffort; uniquePolicy: UniquePolicy; detail: boolean }): string`
  - `buildArtifact(res: RunResult, opts): object` — includes model, seed, effort, policy, per-slot mods/tiers, assumptions, “не проверено” list.

- [ ] **Step 1: Failing tests** — report contains `Seed:`, `Effort:`, `не проверено` when configured; `detail: false` has no `>` probability numbers; `detail: true` prints `модель, не шансы игры`; each slot line contains base → essence → runes.

- [ ] **Step 2: Run to verify failure** → FAIL.

- [ ] **Step 3: Implement** — pure string builder; include DPS/EHP `original → after`, resist gaps, attributes, points line, and “вне режима” list (flasks/charms/jewels/swap).

- [ ] **Step 4: Run tests** → PASS.

- [ ] **Step 5: Commit** — `git commit -m "feat(noTrade): report and reproducible artifact"`

---

### Task 9: MCP tool registration

**Files:**
- Create: `src/handlers/noTradeHandler.ts`
- Modify: `src/server/toolSchemas.ts` (new `getNoTradeToolSchemas()` after `getOptimizationToolSchemas`), `src/server/toolRouter.ts` (import + `getArgSpecByTool()` + dispatch case), `src/index.ts` (advertise the schema group), `tools/poe2/tool-parity.mjs` (args entry), `tests/unit/truncatableSchemas.test.ts` if it enumerates groups.
- Test: `tests/unit/noTrade/handler.test.ts`, `tests/unit/noTrade/routing.test.ts`

**Interfaces:**
- Produces: `handleCreateNoTradeBuild(context, args): Promise<{ content: [{ type: "text"; text: string }] }>`; schema name `create_no_trade_build` with the spec’s properties and `required: ["mode"]`.

- [ ] **Step 1: Failing tests** — router test asserts `create_no_trade_build` dispatches to the handler with parsed args; handler test uses a fake context and asserts the response contains `savedPath` and the report header; missing `build_name` in `regear` returns an error mentioning `build_name`.

- [ ] **Step 2: Run to verify failure** → FAIL.

- [ ] **Step 3: Implement** — schema (description explicitly says “no trade calls; works with POE_TRADE_ENABLED=false”), router case builds `{ ...contextBuilder.buildAdvancedOptimizationContext(), data: await loadPoe2Data(), policy }` and calls the handler; handler validates mode-specific required args, resolves `buildDir` under `POB_DIRECTORY` (create it with `fs.mkdirSync(recursive)`), calls `runNoTrade`, writes the JSON artifact next to the XML, returns text.

- [ ] **Step 4: Run tests** — `npx jest tests/unit/noTrade` → PASS. Also `npm run build`.

- [ ] **Step 5: Commit** — `git commit -m "feat(noTrade): register create_no_trade_build MCP tool"`

---

### Task 10: No-trade guard and integration checks

**Files:**
- Create: `tests/unit/noTrade/noTradeGuard.test.ts`, `tests/poe2/notrade.mjs`
- Modify: `src/handlers/noTradeHandler.ts` (accept optional injected trade client solely to prove it is unused? **No** — do not inject; instead the test asserts the handler source/context never receives one).

- [ ] **Step 1: Failing tests**

```ts
test("the handler never touches a trade client", async () => {
  const throwing = new Proxy({}, { get() { throw new Error("trade called"); } });
  const ctx = fakeContext({ tradeClient: throwing });
  await expect(handleCreateNoTradeBuild(ctx, { mode: "regear", build_name: "x.xml" })).resolves.toBeDefined();
});

test("runs with POE_SESSION_ID unset and POE_TRADE_ENABLED=false", async () => {
  delete process.env.POE_SESSION_ID; process.env.POE_TRADE_ENABLED = "false";
  await expect(runNoTrade({ ...args, lua: fakeFullLua({}) })).resolves.toBeDefined();
});
```

- [ ] **Step 2: Run to verify failure** → FAIL (or passes trivially; then add the artifact assertion that no `trade` key exists).

- [ ] **Step 3: Implement** — ensure handler context type has no trade dependency; add `assertNoTradeArtifacts(artifact)` that rejects a `trade`/`price` field.

- [ ] **Step 4: PoE2 live script** `tests/poe2/notrade.mjs` — boots the real bridge, runs `regear` on `tests/fixtures/poe2/new-build.xml` with a white baseline, saves to a temp folder under `builds/.pob-mcp/notrade-test`, reloads the saved XML, asserts 10 slots have generated items and `parse_item` reports no `unparsed`.

- [ ] **Step 5: Commit** — `git commit -m "test(noTrade): prove no trade calls and live save/reload"`

---

### Task 11: Live smoke, docs, journal

**Files:**
- Create: `builds/2026-12-02_notrade-mode/JOURNAL.md`, `builds/2026-12-02_notrade-mode/REPORT.md`
- Modify: `docs/superpowers/specs/2026-12-02-no-trade-build-mode-design.md` (status + any deviation), `tools/README.md` (mention the tool), `AGENTS.md` only if the user asks.

- [ ] **Step 1: Run a real `create_no_trade_build` regear** on a real build in `builds/` (pick one the user names; otherwise `builds/2026-11-28_weapon-set-eval/*.xml`). Save the JSON artifact + XML in `builds/2026-12-02_notrade-mode/`.
- [ ] **Step 2: Verify evidence** — reload saved XML, recompute DPS/EHP from the file, compare with the report; confirm 10 slots have crafted items, `parse_item` has no `unparsed`, resist gaps printed, `points_check` passes.
- [ ] **Step 3: Write `REPORT.md`** with model, seed, effort, per-slot table, before/after, what is “не проверено”, and axes not covered (flasks, charms, jewels).
- [ ] **Step 4: Run full gates** — `npm run build && npm test && npm run test:poe2`; paste results into the journal.
- [ ] **Step 5: Commit** — `git commit -m "docs(noTrade): smoke run journal and report"`

---

## Self-Review Notes

- Spec coverage: data/manifest (Task 1), availability (2), craft model + text + legality (3), uniques (4), gear (5), tree (6), both flows (7), report/detail (8), tool surface (9), no-trade proof (10), live evidence (11).
- Deliberately out of v1 and named in the report: flasks, charms, jewels, weapon-swap set, Ring 3, Pass 2 uniques.
- Type consistency: `CraftedItem` is the single item type across Tasks 3–8; `SlotOutcome` across 5, 7, 8; `GearLua`/`TreeLua` are injected interfaces so no test needs a live PoB2.
- Tree grower measurement uses `calcWith({addNodes})` (non-mutating), not `updateTreeDelta`, so a rejected candidate cannot leave the build changed.
