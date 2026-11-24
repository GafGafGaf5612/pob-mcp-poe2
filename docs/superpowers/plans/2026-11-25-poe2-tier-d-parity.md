# PoE2 Tier D parity and README — Plan 5

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Finish the port roadmap where the data supports it: every Tier B tool works on PoE2 data or carries a reason that names the missing data, Tier D tools are implemented where the 0.5 client data supports them, Tier C stays explicit `notSupported`, and README/`.mcp.json` describe the PoE2 server.

**Architecture:** Each tool keeps its upstream handler and gains a PoE2 data path; no PoE1 assumptions leak into PoE2 answers. Tier C tools return `notSupported` with a reason grounded in missing PoE2 data, never a guessed number.

**Tech Stack:** Node 22 ESM/TypeScript, PoB2 0.23.1 data, decoded client tables (`tools/data/poe2-client`), `tools/data/*_poe2.json`.

**Spec:** `docs/superpowers/specs/2026-11-23-poe2-port-design.md` §2.1 (tiers), §9.

## Global Constraints

- PoE2 only; every number comes from PoB2, client data with a path/hash, or a source line; otherwise the answer says "not verified".
- Tier C (`analyze_*_cluster_jewels`, `search_cluster_jewels`, `suggest_watchers_eye`, `find_arbitrage`) stays `notSupported` with a current reason.
- `notSupported` is a last resort; a Tier B tool that is still unsupported needs a reason that names the missing data file.
- No `AGENTS.md` edits.

## Current state (2026-11-25)

Parity: **94 ok / 8 notSupported / 11 skipped / 0 errors**
(`builds/2026-11-23_poe2-port/logs/plan6-final-offline.log`).

Remaining `notSupported`:

| Tool | Tier | State |
|---|---|---|
| `classify_item_affixes` | B | **done**: explicit `ModItem.lua`, empty master list; `+160 to maximum Life` → `Prefix "Fecund" (IncreasedLife)`, ilvl 65 |
| `check_boss_readiness` | D | **done**: client bosses; Jamanra 188,875 HP, TTK from build DPS; skill damage not modelled |
| `list_craftable_mods` | B | bench crafts do not exist in PoE2; runes/essences not wired |
| `suggest_crafting` | B | no PoE2 crafting/price source |
| `generate_shopping_list` | B | **done**: live trade2 bands, 4th lot/median, Exalted/chaos/divine; 4 slots per call (rate policy) |
| `gem_upgrade_path` | B | PoE1 advice (20/21, Hillock); PoE2 gem rules need separate work |
| `plan_leveling` | D | **done**: 29 rewards in 8 chapters, 24 weapon-set points, client area levels; 17/29 PoB2 levels differ from the 0.5.5h client and both are shown |
| `create_budget_build` | D | **done**: same real band plan as the shopping list; no PoE1 chaos tiers |
| cluster jewels ×3 | C | PoE2 has no cluster jewels |
| `suggest_watchers_eye` | C | not in PoB2 data |
| `find_arbitrage` | C | single rate per currency, no spread |

## Tasks

### Task 1: `classify_item_affixes` on PoE2 explicit mods (done)

**Files:** `src/services/modDataStore.ts`, `src/handlers/affixHandlers.ts`, `tests/poe2/affix-classify.mjs`.

- [x] `loadMasterMods()` returns `[]` for PoE2 (no `ModMaster.lua`).
- [x] Handler no longer returns `notSupported`.
- [x] Test: `+160 to maximum Life` → `Prefix "Fecund" (IncreasedLife)`, ilvl 65.
- [x] Parity 92 ok.

### Task 2: `generate_shopping_list` with PoE2 rates

**Files:** `src/handlers/shoppingListHandlers.ts`, `src/services/` (rate reader), `tests/poe2/shopping.mjs`.

Read `tools/data/rates_poe2.json` (chaos base) and normalise every price to chaos before summing. A missing file or a non-chaos base is an error, not a zero. Test with a small list and assert the total in chaos.

### Task 3: `check_boss_readiness` from client tables

**Files:** `src/handlers/bossReadinessHandlers.ts`, `src/services/poe2BossData.ts`, `tests/poe2/boss.mjs`.

Look up the boss in `WorldAreas`/`MonsterVarieties`, compute base life from `DefaultMonsterStats(areaLevel) × LifeMultiplier`, and compare with the build's DPS/EHP from the loaded build. Any scaling rule that is not in the data is reported as "not verified", not guessed.

- [x] `src/services/poe2BossData.ts` builds the boss index and derives HP/damage.
- [x] Handler reports HP, TTK (60 s policy), EHP and the base damage model; boss skill damage, resistances and pinnacle scaling are labelled "not modelled".
- [x] Test: Jamanra 188,875 HP (31,065 × 608%), TTK 1.89 s at 100k DPS; unknown boss lists the top 10 by HP.
- [x] Parity 93 ok.

### Task 4: `plan_leveling` from `QuestRewards.lua` and `WorldAreas` (done)

**Files:** `src/handlers/levelingHandlers.ts`, `src/services/poe2Leveling.ts`, `tests/poe2/leveling.mjs`.

Generate acts from `WorldAreas.Act`/`AreaLevel`, rewards from `QuestRewards.lua`; no hand-written route. Where the client has no order, say so.

- [x] `parseLuaLiteralFile` exported from `modDataStore.ts`; Lua escapes decoded properly.
- [x] 29 rewards in 8 chapters; 24 weapon-set passive points from `questPoints`.
- [x] Client `WorldAreas` levels joined by normalized name; 29/29 matched.
- [x] 17/29 levels disagree with PoB2 and both are shown (e.g. Wolvenhold 56 vs 64).
- [x] Main skill gem item level from client `SkillGems.MinLevelReq`; no starter gem invented.
- [x] Test: Clearfell, Interlude 1, Epilog, totals, disagreements.
- [x] Parity 94 ok.

### Task 5: `create_budget_build`

Depends on trade bands and rates; implement only after Tasks 2–4, with real lots. Not done in this slice: its PoE2 answer needs live per-slot lots and a chaos/divine budget model, not renamed PoE1 chaos tiers.

### Task 7: PoE2 `tools/pinnacle` (done)

**Files:** `tools/poe2/pinnacle.mjs`, `tests/poe2/pinnacle.mjs`.

- [x] `list`: 22 encounters, split into pinnacle and campaign-level rows.
- [x] `show`: HP formula, DPS for 60/30/15 s, base-hit model, campaign warning.
- [x] `report --dps --ehp`: Markdown verdict block.
- [x] `check`: client index hash, decoded tables, 22 encounters, finite HP.
- [x] Test: Arbiter 147,381 HP (14,887 × 990%), Jamanra 188,875 HP, Zarokh campaign level 22.
- [x] `check_boss_readiness` warns when the only client row is the campaign version.

### Task 6: README and `.mcp.json`

- [x] README: PoE2 fork notice, parity, data files, setup env.
- [x] `.mcp.json`: `POB_GAME=poe2`, `POB2_ROOT`, this repo's `POB_DIRECTORY`.

## Acceptance

- [x] Parity stays at 0 errors; each Tier B/D tool is either working with a test or has a reason naming the missing data.
- [x] `npm run test:poe2` is green (offline; live trade is `npm run test:poe2:live`).
- [x] README/`.mcp.json` match the PoE2 setup.
